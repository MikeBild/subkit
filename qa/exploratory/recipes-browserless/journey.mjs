import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_BROWSERLESS_SOURCE: source } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const release=JSON.parse(readFileSync(source,'utf8')).find(row=>row.slug==='browserless');
const report={release:PIN.tag,started:new Date().toISOString(),cases:[],wire:[],fixture:"Local Chromium Browserless-compatible function and independent SendGrid-compatible receiver"};
let key,browser,current,session,reporter;
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  if (current) current.http.push({method,route:path,expected:status,actual:result.status,code:result.data?.code,
    ...(path==='/v1/workflows/drafts'&&result.status!==status?{diagnostic:result.data}:{})});
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn(identity) {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(identity);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip=page.getByTestId('setup-skip');
  const nav=page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.waitFor();
  return { page, csrf };
}

let model,invocation;
async function configureModel(tenant) {
  const modelCredential = randomUUID();
  model = createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' ||
      req.headers.authorization !== 'Bearer ' + modelCredential) {
      res.writeHead(404).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const toolName = invocation?.tool ?? 'call_connector';
    const prior = body.messages.some(message => message.tool_calls?.some(call => call.function.name === toolName));
    const user = JSON.stringify(body.messages.findLast(message => message.role === 'user')?.content);
    const allowed = body.tools?.some(tool => tool.function.name === toolName);
    const call = invocation && user?.includes(invocation.marker) && !prior && allowed ? {
      index: 0, id: 'call_' + invocation.marker, type: 'function',
      function: { name: toolName, arguments: JSON.stringify(invocation.args) },
    } : null;
    if (invocation && user?.includes(invocation.marker)) invocation.modelEvents.push({ offered: allowed, requested: Boolean(call), prior });
    const meta = { id: 'browserless-fixture-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic digest operation finished.';
    const finish = call ? 'tool_calls' : 'stop';
    const usage = { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...meta, usage,
        object: 'chat.completion', choices: [{ index: 0, finish_reason: finish,
          message: { role: 'assistant', content, ...(call && { tool_calls: [call] }) } }] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const frame = (choices, extra) => res.write('data: ' + JSON.stringify({ ...meta,
      object: 'chat.completion.chunk', choices, ...extra }) + '\n\n');
    frame([{ index: 0, delta: { role: 'assistant', ...(call ? { tool_calls: [call] } : { content }) }, finish_reason: null }]);
    frame([{ index: 0, delta: {}, finish_reason: finish }]);
    frame([], { usage });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  const set = (path, value, workspace = false) => api('/v1/settings/' + path + (workspace ? '?tenant=' + tenant : ''),
    { method: 'PUT', body: { value } });
  await set('llm.providers.openai.base_url', 'http://127.0.0.1:' + model.address().port + '/v1');
  await set('llm.providers.openai.api_key', modelCredential);
  await set('llm.provider', 'openai');
  await set('llm.model', 'gpt-4.1-mini', true);
  await set('llm.provider', 'openai', true);
  await set('llm.api_key', modelCredential, true);
  const revision = (await api('/v1/settings')).active_revision;
  for (let i = 0; i < 35; i++) {
    if (readFileSync('engine.private.log', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) break;
    await delay(250);
  }
}

async function oneShot(workflow,input) {
  const marker='digest-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+workflow.slug,args:input,modelEvents:[]};
  const page=reporter.page;
  await page.goto(base+'/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill('Run this synthetic digest operation. Reference '+marker);
  await page.getByTestId('chat-composer-submit').click();
  const allow=page.getByRole('button',{name:'Run once',exact:true}).first();
  await allow.waitFor({timeout:10000});
  const beforeApproval=report.wire.length;
  await allow.screenshot({path:join(evidence,workflow.slug+'-approval.png')});
  const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
    /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
  assert.equal(decision.status(),200);
  for(let i=0;i<150;i++){
    const list=await api('/v1/executions?workflow_id='+workflow.id);
    const row=(list.items??list).find(v=>['failed','succeeded'].includes(v.status)&&v.hold_writes!==true);
    if(row) return {execution_id:row.execution_id??row.id,status:row.status,approval:decision.status(),beforeApproval};
    await delay(250);
  }
  throw new Error('No completed one-shot execution in history');
}

const recipe=release.recipes.find(r=>r.slug==='scrape-then-email-digest');
const code=recipe.workflow.steps[0].body.code;
const {default:extract}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const extractToken=randomUUID();
const receiverToken=randomUUID();
const mail=[];
const articleVisits=[];
let restored=false;
let extractionBrowser;
const provider=createServer(async(req,res)=>{
  const json=(status,body)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(body));
  const url=new URL(req.url,'http://127.0.0.1');
  try {
    if(req.method==='GET' && url.pathname==='/ledger')return json(200,mail);
    if(req.method==='GET' && ['/shifts','/feed'].includes(url.pathname)){
      const available=url.pathname==='/shifts'||restored;
      const rows=url.pathname==='/shifts'?['09:05 Dock North','10:10 Dock South']:['11:15 Dock West'];
      const raw=rows.map(row=>row.replace(/^0/,''));
      articleVisits.push({path:url.pathname,available,at:new Date().toISOString()});
      res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
      return res.end(`<!doctype html><main id="shifts"></main><aside class="shift">99:99 Outside feed</aside><script>
        if (${available}) setTimeout(()=>{${JSON.stringify(raw).replace(/[<>/\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))}.forEach(text=>{
          const el=document.createElement('div');el.className='shift';el.textContent=text;
          document.querySelector('#shifts').append(el);
        });},1100);
      </script>`);
    }
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const input=raw?JSON.parse(raw):null;
    if(req.method==='POST'&&url.pathname==='/chrome/function'){
      const authenticated=url.searchParams.get('token')===extractToken;
      if(!authenticated||input.code!==code||!['/shifts','/feed'].some(path=>input.context?.TARGET_URL===origin+path)||
          input.context?.ROW_SELECTOR!=='#shifts .shift'){
        report.wire.push({surface:'extract',authenticated,status:400,codeMatched:input.code===code});
        return json(400,{error:'fixture credentials or contract'});
      }
      const page=await extractionBrowser.newPage();
      try{
        // Mirror the function's Puppeteer-shaped interface using owned Chromium.
        const result=await extract({context:input.context,page:{
          goto:target=>page.goto(target,{waitUntil:'load'}),
          waitForSelector:(selector,options)=>page.waitForSelector(selector,options),
          evaluate:(fn,arg)=>page.evaluate(fn,arg),
          reload:()=>page.reload({waitUntil:'load'}),
          url:()=>page.url(),
        }});
        report.wire.push({surface:'extract',authenticated,status:200,data:result.data,visits:articleVisits.slice()});
        return json(200,result.data);
      } finally { await page.close(); }
    }
    if(req.method==='POST'&&url.pathname==='/v3/mail/send'){
      const authenticated=req.headers.authorization==='Bearer '+receiverToken;
      report.wire.push({surface:'receiver',authenticated,status:authenticated?202:401,body:input});
      if(!authenticated)return json(401,{error:'invalid synthetic credential'});
      mail.push(input);
      return res.writeHead(202).end();
    }
    return json(404,{error:'unknown fixture route'});
  }catch(error){
    report.wire.push({surface:'fixture',error:String(error.message).split('\n')[0]});
    return json(500,{error:'fixture failure'});
  }
});
await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+provider.address().port;
const ledger=async()=>(await fetch(origin+'/ledger')).json();
const bindings={};
async function storeConnector(slug,credential){
  const connector=await api('/v1/connectors',{method:'POST',status:201,body:{name:'Owned '+slug,slug,
    driver:'http',environment:'dev',auth_type:credential.mode,base_url:origin,template_slug:slug,template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:credential});
  bindings[slug]=connector.id;
}
async function run(path,configured,label,finite=false){
  const stock=(await api('/v1/connector-templates/browserless/recipes/'+recipe.slug)).workflow;
  assert.deepEqual(stock,recipe.workflow);
  const definition={...stock,slug:'qa-browserless-'+label+'-'+(finite?'bounded':configured?'configured':'stock')};
  if(configured){
    definition.steps=stock.steps.map(step=>{
      if(step.id==='normalise') return {...step,expression:step.expression.replace(/\bresult\b/g,'scraped')};
      if(step.kind!=='request')return step;
      const {url,...rest}=step;
      const [slug,route]=/^\$\{connector\.([^}]+)\.base_url\}(.*)$/.exec(url).slice(1);
      return {...rest,connector_id:bindings[slug],path:route,...(finite&&{boundary:{variables:{},max_calls:1,max_body_bytes:8192}})};
    });
  }
  const attempt={slug:recipe.slug,variant:configured?'configured':'stock',mode:finite?'finite-authority':'cockpit-run-once',label,steps:[],wire:[]};
  current.attempts.push(attempt);
  const offset=report.wire.length;
  try {
    const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    const wf='/v1/workflows/'+draft.workflow_id;
    const preview=await api(wf+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
    attempt.review={version:draft.version_id,issues:preview.manifest.issues,digest:preview.digest};
    const approval={workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev'};
    const input={target_url:origin+path,row_selector:'#shifts .shift',digest_recipient:'coordinator@example.test',
      digest_sender:'digest@example.test',digest_subject:'Warehouse shifts'};
    let launched;
    if(finite){
      const authority=await api(wf+'/execution-authorities',{...session,method:'POST',status:201,body:{
        ...approval,...preview.suggested_bounds,max_runs:1,activation:{expected_current_version_id:null},
      }});
      const beforeApproval=report.wire.length;
      const response=await api('/v1/executions',{...reporter,method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,
        input,idempotency_key:definition.slug,execution_authority_id:authority.id}});
      launched={...response,beforeApproval,approval:201};
    }else{
      await api(wf+'/activate-draft',{...session,method:'POST',body:{...approval,expected_current_version_id:null}});
      launched=await oneShot({id:draft.workflow_id,slug:definition.slug},input);
    }
    assert.equal(launched.beforeApproval,offset);
    const ref='/v1/executions/'+launched.execution_id;
    const detail=await api(ref);
    assert.equal(detail.workflow_version_id,draft.version_id);
    const steps=await api(ref+'/steps');
    attempt.steps=(steps.items??steps).map(step=>({status:step.status,key:step.step_key,output:step.output_preview,error:step.error}));
    attempt.run={id:launched.execution_id,status:launched.status,approval:launched.approval,outcome:detail.outcome};
    const page=reporter.page;
    await page.goto(base+'/cockpit/runs/'+launched.execution_id);
    const timeline=page.getByTestId('run-detail-steps');
    await timeline.waitFor();
    attempt.cockpit=await timeline.innerText();
    await timeline.screenshot({path:join(evidence,definition.slug+'-result.png')});
    const normalise=page.getByTestId('run-detail-step-1');
    if(await normalise.isVisible()){
      await normalise.click();
      const technical=page.getByTestId('run-step-technical');
      await technical.getByText('Technical details',{exact:true}).first().click();
      const output=technical.getByTestId(attempt.steps[1]?.status==='failed'?'run-step-error':'run-step-output');
      if(await output.isVisible()){
        attempt.visibleNormalisation=await output.innerText();
        await output.screenshot({path:join(evidence,definition.slug+'-normalise.png')});
      }
    }
  }catch(error){attempt.diagnostic=String(error.message).split('\n').slice(0,6).join('\n');}
  attempt.wire=report.wire.slice(offset);
  return attempt;
}
function assertDigest(delivery,count){
  assert.deepEqual(delivery.personalizations,[{to:[{email:'coordinator@example.test'}]}]);
  assert.deepEqual(delivery.from,{email:'digest@example.test'});
  assert.equal(delivery.subject,'Warehouse shifts');
  assert.deepEqual(delivery.content,[{type:'text/plain',value:count+' rows scraped.'}]);
}
async function measure(path,label){
  const before=await ledger();
  const stock=await run(path,false,label);
  let observed=stock;
  if(!stock.wire.length && (await ledger()).length===before.length && stock.run?.status!=='succeeded'){
    observed=await run(path,true,label);
  }
  const exactApproval=observed.steps.find(step=>step.key==='send_digest')?.error?.message;
  if(exactApproval?.includes('prepared_request_changed') && (await ledger()).length===before.length){
    observed=await run(path,true,label,true);
  }
  return {before,after:await ledger(),observed};
}
async function goal(id,expected,execute){
  current={id,expected,attempts:[],http:[]};
  report.cases.push(current);
  try{await execute();current.result='passed';}
  catch(error){current.result='inconclusive';current.diagnostic=String(error.message).split('\n').slice(0,6).join('\n');process.exitCode=1;}
  finally{current=undefined;}
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'reviewer@example.test',tenant_name:'Synthetic Shift Digest',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const admin=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Digest reviewer'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  session=await signIn(admin);
  await storeConnector('browserless',{mode:'query',query:{token:extractToken}});
  await storeConnector('sendgrid',{mode:'bearer',token:receiverToken});
  await configureModel(boot.tenant_id);
  const member=await api('/v1/identity/users',{method:'POST',status:201,body:{email:'operator@example.test',display_name:'Shift coordinator',role:'member',invite:{}}});
  const adminKey=key;
  key=undefined;
  reporter=await signIn((await api('/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}})).api_key);
  key=adminKey;
  extractionBrowser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
  await goal('browserless-shift-coordinator-receives-one-digest-after-delayed-render',
    'Read two matching delayed shift rows with normalized times and deliver one digest to the intended receiver.',async()=>{
    const result=await measure('/shifts','delayed');
    current.readback=result;
    assert.equal(result.observed.run?.status,'succeeded');
    assert.deepEqual(result.observed.steps.find(s=>s.key==='normalise').output.rows,[{text:'09:05 Dock North'},{text:'10:10 Dock South'}]);
    assert.equal(result.after.length-result.before.length,1);
    assertDigest(result.after.at(-1),2);
  });
  await goal('browserless-coordinator-suppresses-digest-for-missing-feed-and-recovers',
    'Suppress delivery when the selected feed is missing and send exactly one digest after the feed is restored.',async()=>{
    const missing=await measure('/feed','missing');
    current.missing=missing;
    assert.equal(missing.observed.run?.status,'failed');
    assert.ok(missing.observed.wire.some(row=>row.data?.error==='selector_missing'));
    assert.deepEqual(missing.after,missing.before);
    restored=true;
    const recovered=await measure('/feed','restored');
    current.recovered=recovered;
    assert.equal(recovered.observed.run?.status,'succeeded');
    assert.equal(recovered.after.length-recovered.before.length,1);
    assertDigest(recovered.after.at(-1),1);
  });
}catch(error){report.fixtureError=String(error.message).split('\n').slice(0,8).join('\n');process.exitCode=1;}
finally {
  report.finished=new Date().toISOString();
  report.ledger=await ledger();
  report.articleVisits=articleVisits;
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await extractionBrowser?.close();
  await browser?.close();
  if(model)await new Promise(resolve=>model.close(resolve));
  await new Promise(resolve=>provider.close(resolve));
}
