import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const {QA_BASE, QA_FIRST_OUTPUT, QA_FIRST_BOOTSTRAP, QA_PLAYWRIGHT_MODULE} = process.env;
const base = new URL(QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const {chromium} = await import(QA_PLAYWRIGHT_MODULE ? pathToFileURL(QA_PLAYWRIGHT_MODULE).href : 'playwright');
const root = '/v1/conversations';
const result = {id:'chat-member-delete-selected-conversation-preserving-sibling', status:'inconclusive',
  started:new Date().toISOString(), http:[]};
let admin, browser, page;

async function request(path, key, method='GET', body) {
  const res = await fetch(new URL(path, base), {method, signal:AbortSignal.timeout(15000),
    headers:{...(key && {authorization:'Bearer '+key}), ...(body && {'content-type':'application/json'})},
    body:body && JSON.stringify(body)});
  const value = await res.json().catch(()=>null);
  result.http.push({method, path:path.replaceAll(/[a-f0-9-]{36}/g,':id'), status:res.status, code:value?.code});
  return {status:res.status, value};
}

async function expect(path, key, status, method, body) {
  const response = await request(path, key, method, body);
  assert.equal(response.status, status, path);
  return response.value;
}

async function openSession(key) {
  const context = await browser.newContext({locale:'en-US',viewport:{width:1440,height:960},reducedMotion:'reduce'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  const tab = await context.newPage();
  await tab.goto(base.href);
  await tab.getByTestId('auth-provider-api-key').click();
  const field = tab.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await tab.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav=tab.getByTestId('nav-workflows').filter({visible:true}), skip=tab.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  return tab;
}

async function capture(tab,name) {
  await tab.screenshot({path:join(QA_FIRST_OUTPUT,name+'.png'),animations:'disabled',
    mask:[tab.getByText(/@example\.test/).filter({visible:true})]});
}

const thread = id=>base.origin+'/cockpit/chat/'+id;
const transcript = data=>data.messages.map(msg=>({id:msg.id,role:msg.role,
  text:msg.parts.filter(part=>part.type==='text').map(part=>part.text).join('')}));

async function create(prompt,key) {
  await page.goto(base.origin+'/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill(prompt);
  await page.getByTestId('chat-composer-submit').click();
  await page.waitForURL(/\/cockpit\/chat\/[a-f0-9-]{36}$/);
  const id=page.url().split('/').at(-1);
  for (let i=0;i<50;i++) {
    const detail=await expect(root+'/'+id,key,200);
    const messages=transcript(detail);
    if (messages.some(msg=>msg.role==='assistant' && msg.text) && detail.conversation.status !== 'running') {
      assert.ok(messages.some(msg=>msg.role==='user' && msg.text===prompt));
      await page.getByTestId('chat-menu').click();
      await page.getByTestId('chat-rename').click();
      const dialog=page.getByTestId('conversation-rename-dialog');
      await dialog.getByTestId('conversation-rename-title').fill(prompt);
      await dialog.getByRole('button',{name:'Rename',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
      return {id,messages};
    }
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  throw new Error('No completed synthetic chat');
}

try {
  admin=(await expect('/v1/bootstrap/complete',null,200,'POST',{
    token:QA_FIRST_BOOTSTRAP,admin_email:'chat-owner@example.test',tenant_name:'Synthetic Chat Workspace',
    llm_provider:'mock',llm_api_key:'mock',
  })).api_key;
  const member=await expect('/v1/identity/users',admin,201,'POST',{
    email:'chat-operator@example.test',display_name:'Synthetic Chat Operator',role:'member',invite:{},
  });
  const key=(await expect('/v1/identity/invites/redeem',null,200,'POST',{token:member.invite.plaintext_token})).api_key;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  page=await openSession(key);
  const target=await create('Dispatch handoff 17 draft',key);
  const sibling=await create('Dispatch handoff 17 final',key);
  assert.notEqual(target.id,sibling.id);
  result.before={target,sibling};
  await page.goto(thread(target.id));
  await page.getByText('Dispatch handoff 17 draft',{exact:true}).first().waitFor();
  await page.getByTestId('chat-menu').click();
  await page.getByTestId('chat-delete').click();
  const confirm=page.getByTestId('conversation-delete-dialog');
  result.confirmation=await confirm.innerText();
  assert.match(result.confirmation,/Dispatch handoff 17 draft/);
  await capture(page,'confirmation');
  const [deleted]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='DELETE' && new URL(r.url()).pathname===root+'/'+target.id),
    confirm.getByRole('button',{name:'Delete',exact:true}).click(),
  ]);
  result.delete_status=deleted.status();
  const direct=await request(root+'/'+target.id,key);
  const list=await expect(root+'?owner=me',key,200);
  const retained=await expect(root+'/'+sibling.id,key,200);
  result.after={target_status:direct.status,target_in_list:list.items.some(item=>item.id===target.id),
    sibling_in_list:list.items.some(item=>item.id===sibling.id),sibling_unchanged:JSON.stringify(transcript(retained))===JSON.stringify(sibling.messages)};
  if (!deleted.ok() || direct.status!==404 || result.after.target_in_list || !result.after.sibling_in_list || !result.after.sibling_unchanged) {
    result.status='failed';
    await capture(page,'visible-failure');
    throw new Error('Delete result or independent readback differed from expected');
  }
  const fresh=await openSession(key);
  await fresh.goto(thread(sibling.id));
  await fresh.getByText('Dispatch handoff 17 final',{exact:true}).first().waitFor();
  await capture(fresh,'fresh-sibling');
  result.status='passed';
} catch (error) {
  result.error=error.message;
  process.exitCode=1;
} finally {
  result.finished=new Date().toISOString();
  writeFileSync(join(QA_FIRST_OUTPUT,'observations.json'),JSON.stringify(result,null,2)+'\n');
  await browser?.close();
}
