import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_SENDGRID_SOURCE: source } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const release=JSON.parse(readFileSync(source,'utf8')).find(row=>row.slug==='sendgrid');
const report={release:PIN.tag,started:new Date().toISOString(),cases:[],wire:[],fixture:"Synthetic SendGrid-compatible API and independent receiver ledger"};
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
    const meta = { id: 'sendgrid-fixture-model', created: 1, model: body.model };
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
  await page.getByTestId('chat-composer-input').fill('Run this synthetic transactional mail operation. Reference '+marker);
  await page.getByTestId('chat-composer-submit').click();
  const allow=page.getByRole('button',{name:'Run once',exact:true}).first();
  let approval=null;
  const beforeApproval=report.wire.length;
  if(await allow.waitFor({timeout:4500}).then(()=>true,()=>false)){
    await allow.screenshot({path:join(evidence,workflow.slug+'-approval.png')});
    const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
      /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
    approval=decision.status();
    assert.equal(approval,200);
  }
  for(let i=0;i<50;i++){
    const list=await api('/v1/executions?workflow_id='+workflow.id);
    const row=(list.items??list).find(v=>['failed','succeeded'].includes(v.status)&&v.hold_writes!==true);
    if(row) return {execution_id:row.execution_id??row.id,status:row.status,approval,beforeApproval};
    await delay(250);
  }
  throw new Error('No completed one-shot execution in history');
}

const main='d-qa-order-confirmation';
const sibling='d-qa-order-confirmation-test';
const templates=[
  {id:sibling,name:'Order confirmation (test)',generation:'dynamic',versions:[{id:'v-test',active:1,subject:'Test order'}]},
  {id:main,name:'Order confirmation',generation:'dynamic',versions:[
    {id:'v-retired',active:0,name:'Old version',subject:'Old receipt'},
    {id:'v-active',active:1,name:'Current version',subject:'Order confirmed'},
  ]},
];
const bounces=[
  {email:'buyer-archive@example.test',created:1795430000,status:'550',reason:'Retired mailbox'},
  {email:'buyer-old@example.test',created:1795430400,status:'550',reason:'Mailbox unavailable'},
];
const allowed='buyer-new@example.test';
const token=randomUUID();
const mail=[];
const controlToken=randomUUID();
const sendInput={from:'orders@example.test',to:allowed,template_id:main,data:{first_name:'Mira',order_id:'ORDER-204'}};
const provider=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const reply=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(data===undefined?'':JSON.stringify(data));
  if(req.method==='GET'&&url.pathname==='/ledger'&&req.headers.authorization==='Bearer '+controlToken){
    return reply(200,{mail,templates,bounces});
  }
  let raw='';
  for await(const chunk of req)raw+=chunk;
  const body=raw?JSON.parse(raw):null;
  const authenticated=req.headers.authorization==='Bearer '+token;
  let status=authenticated?404:401;
  let data={errors:[{message:authenticated?'Unknown fixture route':'Synthetic credential missing'}]};
  if(authenticated&&req.method==='GET'){
    if(url.pathname==='/v3/templates'&&url.searchParams.get('generations')==='dynamic'&&url.searchParams.get('page_size')==='50'){
      status=200;data={result:templates.map(({id,name,generation})=>({id,name,generation}))};
    }else if(url.pathname==='/v3/templates/'+main){status=200;data=templates[1];}
    else if(url.pathname==='/v3/suppression/bounces'){status=200;data=bounces;}
  }
  if(authenticated&&req.method==='POST'&&url.pathname==='/v3/mail/send'){
    const expected={template_id:main,from:{email:sendInput.from},personalizations:[{to:[{email:allowed}],dynamic_template_data:sendInput.data}]};
    if(JSON.stringify(Object.keys(body).sort())===JSON.stringify(Object.keys(expected).sort())&&
       body.template_id===main&&body.from?.email===sendInput.from&&body.personalizations?.length===1&&
       body.personalizations[0].to?.length===1&&body.personalizations[0].to[0].email===allowed&&
       body.personalizations[0].dynamic_template_data?.first_name==='Mira'&&
       body.personalizations[0].dynamic_template_data?.order_id==='ORDER-204'){
      const version=templates[1].versions.find(row=>row.active===1);
      mail.push({template_id:main,resolved_fixture_version:version.id,recipient:allowed,subject:version.subject,
        dynamic_template_data:body.personalizations[0].dynamic_template_data});
      status=202;data=undefined;
    }else{status=400;data={errors:[{message:'Unexpected template, data or recipient'}]};}
  }
  report.wire.push({method:req.method,path:url.pathname,query:Object.fromEntries(url.searchParams),authenticated,body,status,data});
  return reply(status,data);
});
await new Promise(resolve=>provider.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+provider.address().port;
const ledger=async()=>{
  const response=await fetch(origin+'/ledger',{headers:{authorization:'Bearer '+controlToken}});
  assert.equal(response.status,200);
  return response.json();
};
let connector;
async function run(slug,input={},bound=false){
  const stock=(await api('/v1/connector-templates/sendgrid/recipes/'+slug)).workflow;
  assert.deepEqual(stock,release.recipes.find(row=>row.slug===slug).workflow);
  const definition={...stock,slug:'qa-sendgrid-'+slug+'-'+(bound?'bound':'stock')};
  if(bound){
    const {url,...step}=stock.steps[0];
    const prefix='$'+'{connector.sendgrid.base_url}/v3';
    assert.ok(url.startsWith(prefix+'/'));
    const route=url.slice(prefix.length).replace('$'+'{input.template_id}',input.template_id??'');
    definition.steps=[{...step,connector_id:connector.id,path:route}];
  }
  const entry={slug,variant:bound?'bound':'stock',input};
  current.attempts.push(entry);
  const offset=report.wire.length;
  try{
    const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    const path='/v1/workflows/'+draft.workflow_id;
    const review=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
    entry.review={version:draft.version_id,digest:review.digest,issues:review.manifest.issues};
    const approval={workflow_version_id:draft.version_id,expected_manifest_digest:review.digest,execution_environment:'dev'};
    await api(path+'/activate-draft',{...session,method:'POST',body:{...approval,expected_current_version_id:null}});
    let launched;
    if(stock.steps[0].method==='GET'){
      launched=await api('/v1/executions',{...reporter,method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,
        input,idempotency_key:definition.slug}});
    }else{
      launched=await oneShot({id:draft.workflow_id,slug:definition.slug},input);
      assert.equal(launched.approval,200);
      assert.equal(launched.beforeApproval,offset);
    }
    const ref='/v1/executions/'+launched.execution_id;
    const detail=await api(ref);
    assert.equal(detail.workflow_version_id,draft.version_id);
    const steps=await api(ref+'/steps');
    const step=(steps.items??steps)[0];
    entry.execution={id:launched.execution_id,status:launched.status,approval:launched.approval??null,
      outcome:detail.outcome,output:step.output_preview,error:step.error};
    const page=reporter.page;
    await page.goto(base+'/cockpit/runs/'+launched.execution_id);
    const timeline=page.getByTestId('run-detail-steps');
    await timeline.waitFor();
    entry.visible=await timeline.innerText();
    await timeline.screenshot({path:join(evidence,definition.slug+'-result.png')});
    const stepsToggle = page.getByTestId('run-detail-steps-toggle'); if (await stepsToggle.getAttribute('aria-expanded') === 'false') await stepsToggle.click();
    await page.getByTestId('run-detail-step-0').click();
    const technical=page.getByTestId('run-step-technical');
    await technical.getByText('Technical details',{exact:true}).first().click();
    const data=technical.getByTestId(launched.status==='failed'?'run-step-error':'run-step-output');
    if(await data.isVisible()){
      entry.visibleDetail=await data.innerText();
      await data.screenshot({path:join(evidence,definition.slug+'-detail.png')});
    }
  }catch(error){entry.diagnostic=String(error.message).split('\n').slice(0,6).join('\n');}
  entry.wire=report.wire.slice(offset);
  return entry;
}
async function compare(slug,input={}){
  const before=(await ledger()).mail.length;
  const stock=await run(slug,input);
  if(stock.execution?.status==='succeeded')return stock;
  assert.equal((await ledger()).mail.length,before);
  return run(slug,input,true);
}
async function goal(id,expected,verify){
  current={id,expected,attempts:[],http:[]};
  report.cases.push(current);
  try{await verify();current.result='passed';}
  catch(error){current.result='inconclusive';current.diagnostic=String(error.message).split('\n').slice(0,6).join('\n');process.exitCode=1;}
  finally{current=undefined;}
}
let stage='bootstrap';
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'reviewer@example.test',tenant_name:'Synthetic Order Mail',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const admin=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{owner_kind:'user',owner_id:boot.user_id,name:'Mail reviewer'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  stage='reviewer sign-in';
  session=await signIn(admin);
  stage='connector setup';
  assert.equal(new URL(release.base_url).pathname,'/v3');
  connector=await api('/v1/connectors',{method:'POST',status:201,body:{name:'Owned SendGrid',slug:'sendgrid',driver:'http',
    environment:'dev',auth_type:'bearer',base_url:origin+'/v3',template_slug:'sendgrid',template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token}});
  report.fixtureBasePath='/v3';
  await configureModel(boot.tenant_id);
  stage='member sign-in';
  const member=await api('/v1/identity/users',{method:'POST',status:201,body:{email:'operator@example.test',display_name:'Order mail operator',role:'member',invite:{}}});
  const adminKey=key;
  key=undefined;
  reporter=await signIn((await api('/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}})).api_key);
  key=adminKey;
  await goal('sendgrid-reopen-active-order-template-and-deliver-one',
    'Distinguish near-name templates, reopen the exact active version and submit one template mail for the owned recipient.',async()=>{
    const before=await ledger();
    const listing=await compare('list-templates');
    const listed=listing.execution?.output??listing.wire.at(-1)?.data;
    assert.equal(listing.execution?.status,'succeeded');
    const selected=listed.result.find(row=>row.name==='Order confirmation').id;
    assert.equal(selected,main);
    assert.ok(listed.result.some(row=>row.id===sibling));
    const detail=await compare('get-template',{template_id:selected});
    assert.equal(detail.execution?.status,'succeeded');
    assert.deepEqual(detail.execution.output,before.templates[1]);
    const active=detail.execution.output.versions.filter(version=>version.active===1);
    assert.deepEqual(active.map(row=>row.id),['v-active']);
    assert.deepEqual((await ledger()).mail,before.mail);
    const sent=await compare('send-from-template',{...sendInput,template_id:selected});
    assert.equal(sent.execution?.status,'succeeded');
    assert.deepEqual(sent.wire.map(row=>[row.path,row.authenticated,row.status]),[['/v3/mail/send',true,202]]);
    assert.deepEqual(sent.wire[0].body,{template_id:main,from:{email:sendInput.from},personalizations:[{
      to:[{email:allowed}],dynamic_template_data:sendInput.data,
    }]});
    const after=await ledger();
    assert.deepEqual(after.mail.slice(before.mail.length),[{template_id:main,resolved_fixture_version:'v-active',
      recipient:allowed,subject:'Order confirmed',dynamic_template_data:sendInput.data}]);
    current.readback={active,mailBefore:before.mail,mailAfter:after.mail};
  });
  await goal('sendgrid-reconcile-bounce-before-choosing-recipient',
    'Read the bounce suppressions, identify the exact retired recipient and leave the mail receiver unchanged.',async()=>{
    const before=await ledger();
    const attempt=await compare('list-suppressions');
    assert.equal(attempt.execution?.status,'succeeded');
    assert.deepEqual(attempt.execution.output,before.bounces);
    const intended='buyer-old@example.test';
    assert.equal(attempt.execution.output.find(row=>row.email===intended).reason,'Mailbox unavailable');
    assert.ok(attempt.visibleDetail?.includes(intended));
    assert.deepEqual(await ledger(),before);
    current.readback={operatorDecision:'Withhold sending to the exact bounced recipient',intended,suppressionRows:before.bounces,receiverUnchanged:true};
  });
}catch(error){report.fixtureStage=stage;report.fixtureError=String(error.message).split('\n').slice(0,8).join('\n');process.exitCode=1;}
finally{
  report.finished=new Date().toISOString();
  report.ledger=await ledger();
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  if(model)await new Promise(resolve=>model.close(resolve));
  await new Promise(resolve=>provider.close(resolve));
}
