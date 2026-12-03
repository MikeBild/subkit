import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync,writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base=process.env.QA_BASE;
const token=readFileSync('bootstrap-token','utf8');
assert.equal(new URL(base).hostname, '127.0.0.1');
const evidence='evidence';

const report = { release:process.env.QA_RELEASE_TAG, model:'deterministic loopback model fixture; released tools execute', status:'held' };
const threads = '/v1/conversations';
const threadPath = id => '/cockpit/chat/' + id;
let admin, browser, page;
const save = () => writeFileSync(evidence + '/observations.json', JSON.stringify(report, null, 2) + '\n');

async function api(path, expected, { key = admin, body } = {}) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const data = await response.json();
  assert.equal(response.status, expected, path + ' ' + (data.code ?? ''));
  return data;
}
async function signIn(key) {
  const next = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  next.setDefaultTimeout(12000);
  await next.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await next.goto(base);
  await next.getByTestId('auth-provider-api-key').click();
  const field = next.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await next.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = next.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
  return next;
}

async function savedMessages(key, id) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const content = await api(threads + '/' + id, 200, { key });
    const messages = content.messages.filter(message => ['user', 'assistant'].includes(message.role));
    if (messages.some(message => message.role === 'assistant' && message.parts.some(part => part.type === 'text'))) {
      return messages.map(message => ({ id: message.id, role: message.role,
        text: message.parts.filter(part => part.type === 'text').map(part => part.text).join('') }));
    }
    await delay(350);
  }
  throw new Error('Conversation did not persist an assistant text reply');
}

const patient=async(read,description)=>{
  for(let i=0;i<65;i++){const value=await read();if(value)return value;await delay(500);}
  throw Error(description);
};
const provider=()=>JSON.parse(readFileSync(evidence+'/provider.json','utf8'));
async function ask(key,gate,expected){
  const prompt='What is the handoff code for the '+gate+' gate?';
  assert.ok(!prompt.includes('@'));
  await page.goto(base+'/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
  const id=new URL(page.url()).pathname.split('/').at(-1);
  const reply=await patient(async()=>{
    const row=await api(threads+'/'+id,200,{key});
    const parts=row.messages.filter(message=>message.role==='assistant').flatMap(message=>message.parts)
      .filter(part=>part.type==='text').map(part=>part.text);
    return parts.some(text=>text.includes(expected))&&{row,parts};
  },'The released chat did not produce the required tool-grounded answer');
  const question=reply.row.messages.find(message=>message.role==='user');
  const userParts=question.parts.map(({type,text})=>({type,text}));
  assert.deepEqual(userParts,[{type:'text',text:prompt}]);
  return {gate,id,prompt,answer:reply.parts.find(text=>text.includes(expected)),userParts};
}
try{
  const boot=await api('/v1/bootstrap/complete',200,{key:null,body:{token,
    admin_email:'qa-source-owner@example.test',tenant_name:'Synthetic policy QA',
    llm_provider:'openai',llm_api_key:'synthetic-offline',llm_model:'qa-offline'}});
  admin=boot.api_key;
  const user=await api('/v1/identity/users',201,{body:{email:'qa-reader@example.test',display_name:'Synthetic staff',role:'member',invite:{}}});
  const member=await api('/v1/identity/invites/redeem',200,{key:null,body:{token:user.invite.plaintext_token}});
  const key=member.api_key;
  assert.equal((await api('/v1/identity/whoami',200,{key})).id,user.id);
  const policies=[];
  for(const gate of ['Alder','Birch']){
    const code=gate.toUpperCase()+'-'+randomUUID().slice(0,8);
    const source=await api('/v1/knowledge-sources/inline',201,{body:{name:gate+' gate policy',
      slug:'gate-'+gate.toLowerCase(),content:'# '+gate+' handoff\n\n'+gate+' gate handoff policy. Handoff code: '+code}});
    policies.push({gate,code,source});
  }
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  page=await signIn(key);
  report.stage='actually search, read, and answer';
  report.threads=[];
  for(const {gate,code,source} of policies){
    const thread=await ask(key,gate,code);
    const reads=provider().filter(row=>row.gate===gate);
    const findings=reads.find(row=>row.tool==='search_knowledge'&&row.hit&&row.source_id===source.id);
    assert.ok(findings,'Missing genuine source search hit');
    const unrelatedId=policies.find(policy=>policy.gate!==gate).source.id;
    assert.ok(!findings.found_source_ids.includes(unrelatedId),'Search found the unrelated control, so its Usage would legitimately include this thread');
    assert.ok(reads.some(row=>row.tool==='read_knowledge'&&row.read&&row.source_id===source.id));
    assert.ok(reads.some(row=>row.reply_from_read));
    report.threads.push({...thread,sourceId:source.id,provider:reads});
    save();
  }
  await page.context().close();
  page=await signIn(key);
  report.stage='reopen implicit usage from a fresh sign-in';
  report.usage=[];
  for(const {source,gate} of policies){
    const expected=report.threads.find(thread=>thread.gate===gate);
    const excluded=report.threads.find(thread=>thread.gate!==gate);
    const filter=new URLSearchParams({owner_kind:'user',referenced_knowledge_source_id:source.id,limit:'8'});
    const linked=await api(threads+'?'+filter,200,{key});
    await page.goto(base+'/cockpit/knowledge/'+source.id);
    await page.getByRole('tab',{name:'Usage',exact:true}).click();
    const section=page.getByRole('button',{name:/Conversations about this/});
    if(await section.isVisible())await section.click();
    const links=page.locator('[data-testid^=kn-use-]');
    const receipt={gate,ids:linked.items.map(({id})=>id),expected:expected.id,excluded:excluded.id};
    report.usage.push(receipt);
    await links.first().waitFor().catch(()=>{});
    await page.screenshot({path:evidence+'/'+gate+'-usage.png',mask:[page.getByText(/@example\.test/).filter({visible:true})]});
    if(!receipt.ids.includes(expected.id)||receipt.ids.includes(excluded.id)){
      report.status='failed';
      throw Error('Source usage HTTP returned the wrong conversation set after the confirmed implicit read');
    }
    assert.deepEqual(receipt.ids,[expected.id]);
    await links.first().waitFor();
    assert.equal(await links.count(),1);
    await links.first().click();
    await page.waitForURL(url=>url.pathname===threadPath(expected.id));
    await page.getByText(expected.prompt,{exact:true}).filter({visible:true}).first().waitFor();
    const saved=await savedMessages(key,expected.id);
    assert.ok(saved.some(message=>message.role==='assistant'&&message.text.includes(expected.answer)));
    receipt.reopened=true;
    await page.screenshot({path:evidence+'/'+gate+'-reopened.png',mask:[page.getByText(/@example\.test/).filter({visible:true})]});
  }
  report.status='passed';
}catch(error){
  report.diagnostic=error.message.replace(/https?:\/\/\S+/g,'[url]').slice(0,1600);
  process.exitCode=1;
}finally{
  await browser?.close();
  save();
}
