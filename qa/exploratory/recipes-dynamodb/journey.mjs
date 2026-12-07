import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence, QA_DYNAMODB_SOURCE: source } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const release=JSON.parse(readFileSync(source,'utf8')).find(row=>row.slug==='aws-dynamodb');
const report={release:PIN.tag,started:new Date().toISOString(),cases:[],wire:[]};
let key,browser,current,session,connector;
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
  if (current) current.http.push({ method, route: path, expected: status, actual: result.status, code: result.data?.code });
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

const table = 'ShipmentReceipts';
const db = 'http://127.0.0.1:' + Number(process.env.QA_DYNAMODB_PORT);
const id = (customer, time) => ({customerId:{S:customer}, eventId:{S:time}});
const row = (customer, time, reference) => ({...id(customer,time), reference:{S:reference}});
const seeded = [
  row('CUS-A','2026-11-20','SHIP-17'),
  row('CUS-A','2026-11-21','SHIP-18'),
  row('CUS-A','2026-11-22','SHIP-19'),
  row('CUS-B','2026-11-21','SHIP-18'),
  row('CUS-B','2026-11-23','SHIP-20'),
];
const receipt = {...row('CUS-A','2026-11-23','SHIP-20'), units:{N:'12.50'}, received:{BOOL:true}, note:{NULL:true}};
const wire = report.wire;
report.image = process.env.QA_DYNAMODB_IMAGE;
async function native(operation, payload) {
  const result=execFileSync('curl',['--noproxy','*','--silent','--show-error','--max-time','6',
    '--aws-sigv4','aws:amz:us-east-1:dynamodb','--user','oracle:synthetic',
    '--header','content-type: application/x-amz-json-1.0',
    '--header','x-amz-target: DynamoDB_20120810.'+operation,
    '--data-binary','@-','--write-out','\n%{http_code}',db+'/'],
    {input:JSON.stringify(payload),encoding:'utf8',stdio:['pipe','pipe','pipe']});
  const split=result.lastIndexOf('\n');
  return {status:Number(result.slice(split+1)),data:JSON.parse(result.slice(0,split))};
}
async function oracle(operation,payload) {
  const result=await native(operation,{TableName:table,...payload});
  assert.equal(result.status,200,operation+' '+JSON.stringify(result.data));
  return result.data;
}
const proxy = createServer(async (req,res)=>{
  try {
    assert.equal(req.url,'/');
    const chunks=[];
    for await(const chunk of req) chunks.push(chunk);
    const bytes=Buffer.concat(chunks);
    const headers={...req.headers};
    headers.connection='close';
    delete headers['transfer-encoding'];
    const result=await fetch(db,{method:req.method,headers,body:bytes,signal:AbortSignal.timeout(5000)});
    const data=await result.json();
    wire.push({method:req.method,target:headers['x-amz-target'],
      sigv4:headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')??false,
      body:JSON.parse(bytes),status:result.status,response:data});
    res.writeHead(result.status,{'content-type':'application/x-amz-json-1.0'}).end(JSON.stringify(data));
  } catch {
    res.writeHead(502).end();
  }
});
await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));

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
    const meta = { id: 'dynamodb-control-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic shipment operation finished.';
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
  const marker='shipment-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+workflow.slug,args:input,modelEvents:[]};
  const page=reporter.page;
  await page.goto(base+'/cockpit/chat/new');
  await page.getByTestId('chat-composer-input').fill('Run this synthetic shipment operation. Reference '+marker);
  await page.getByTestId('chat-composer-submit').click();
  const allow=page.getByRole('button',{name:'Run once',exact:true}).first();
  await allow.waitFor({timeout:10000});
  const beforeApproval=wire.length;
  const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
    /\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
  assert.equal(decision.status(),200);
  for(let i=0;i<50;i++){
    const list=await api('/v1/executions?workflow_id='+workflow.id);
    const row=(list.items??list).find(v=>['failed','succeeded'].includes(v.status)&&v.hold_writes!==true);
    if(row) return {execution_id:row.execution_id??row.id,status:row.status,approval:decision.status(),beforeApproval};
    await delay(250);
  }
  throw new Error('No completed one-shot execution in history');
}

async function recipe(slug,input,configured=false) {
  const product=await api('/v1/connector-templates/aws-dynamodb/recipes/'+slug);
  assert.deepEqual(product.workflow,release.recipes.find(recipe=>recipe.slug===slug).workflow);
  const {url,...raw}=product.workflow.steps[0];
  assert.equal(url,'${connector.aws-dynamodb.base_url}/');
  const body=structuredClone(raw.body);
  if(configured && !input.exclusive_start_key) delete body.ExclusiveStartKey;
  const step=configured?{...raw,body,path:'/',connector_id:connector.id,
    boundary:{variables:{},max_calls:1,max_body_bytes:8192}}:product.workflow.steps[0];
  const definition={...product.workflow,slug:'qa-dynamodb-'+slug+'-'+randomUUID().slice(0,8),steps:[step]};
  const entry={slug,input,variant:configured?'configured':'stock',published:product.workflow,definition};
  current.recipes.push(entry);
  const offset=wire.length;
  try {
    const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    const wf='/v1/workflows/'+draft.workflow_id;
    const review=await api(wf+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
    entry.review={workflow:draft.workflow_id,version:draft.version_id,digest:review.digest,refusals:review.request_refusals};
    const approval={workflow_version_id:draft.version_id,expected_manifest_digest:review.digest,execution_environment:'dev'};
    let run;
    if(configured){
      const authority=await api(wf+'/execution-authorities',{...session,method:'POST',status:201,body:{
        ...approval,...review.suggested_bounds,max_runs:1,activation:{expected_current_version_id:null},
      }});
      assert.equal(wire.length,offset);
      run=await api('/v1/executions',{...reporter,method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,input,
        idempotency_key:definition.slug,execution_authority_id:authority.id}});
    } else {
      await api(wf+'/activate-draft',{...session,method:'POST',body:{...approval,expected_current_version_id:null}});
      assert.equal(wire.length,offset);
      run=await oneShot({slug:definition.slug,id:draft.workflow_id},input);
      assert.equal(run.beforeApproval,offset);
      entry.approval=run.approval;
    }
    const execution='/v1/executions/'+run.execution_id;
    const detail=await api(execution);
    const steps=await api(execution+'/steps');
    const saved=(steps.items??steps)[0];
    entry.run={id:run.execution_id,status:run.status,outcome:detail.outcome,output:configured?run.output:saved?.output_preview,saved:saved?.output_preview,error:saved?.error};
    assert.equal(wire.length,offset+1);
    assert.equal(wire[offset].sigv4,true);
    assert.equal(run.status,'succeeded');
    assert.equal(saved.status,'succeeded');
    assert.deepEqual(entry.run.output,wire[offset].response);
    assert.deepEqual(saved.output_preview,wire[offset].response);
    entry.status='passed';
  } catch(error) {
    entry.error=String(error.message).split('\n')[0];
    entry.code=current.http.at(-1)?.code;
    entry.status=entry.code==='authority_effect_unbound'?'blocked':entry.run?'failed':'inconclusive';
  }
  entry.wire=wire.slice(offset);
  return entry;
}
async function openRun(entry) {
  const page=reporter.page;
  await page.goto(base+'/cockpit/runs/'+entry.run.id);
  await page.getByTestId('run-detail-steps-toggle').waitFor({timeout:12000});
  const stepsToggle = page.getByTestId('run-detail-steps-toggle'); if (await stepsToggle.getAttribute('aria-expanded') === 'false') await stepsToggle.click();
  await page.getByTestId('run-detail-step-0').click({timeout:12000});
  const technical=page.getByTestId('run-step-technical');
  await technical.getByText('Technical details',{exact:true}).first().click();
  const output=technical.getByTestId(entry.status==='failed'?'run-step-error':'run-step-output');
  await output.waitFor({timeout:8000});
  const text=await output.innerText();
  if(entry.status==='failed') assert.match(text,/MissingAuthenticationToken/);
  else assert.deepEqual(JSON.parse(text),entry.run.saved);
  current.cockpit={id:entry.run.id,text};
  await output.screenshot({path:join(evidence,current.id+'.png'),animations:'disabled'});
}
async function attempt(slug,input) {
  let entry=await recipe(slug,input);
  if(entry.status!=='passed' && (slug!=='put-item' || !entry.wire.some(request=>request.status===200))) entry=await recipe(slug,input,true);
  if(entry.status==='failed' && entry.wire.length===1 && entry.wire[0].status===400 &&
      !entry.wire[0].sigv4 && entry.wire[0].response.__type?.endsWith('#MissingAuthenticationToken')) {
    await openRun(entry);
    return entry;
  }
  assert.equal(entry.status,'passed',JSON.stringify({status:entry.status,error:entry.error}));
  return entry;
}
async function goal(id,expected,exercise) {
  current={id,expected,recipes:[],http:[]};
  report.cases.push(current);
  try {
    await exercise();
    current.status=current.recipes.some(entry=>entry.status==='failed')?'failed':'passed';
    current.variant=current.recipes.some(entry=>entry.variant==='configured')?'configured':'stock';
  }catch(error){
    current.status='inconclusive';
    current.error=String(error.message).split('\n').slice(0,6).join('\n');
    process.exitCode=1;
  }finally{current=undefined;}
}
async function connectorControl(operation,body) {
  const offset=wire.length;
  const reply=await api('/v1/connectors/'+connector.id+'/call',{method:'POST',body:{
    method:'POST',path:'/',headers:{'x-amz-target':'DynamoDB_20120810.'+operation,
      'content-type':'application/x-amz-json-1.0'},body:{TableName:table,...body},
  }});
  const observed=wire.slice(offset);
  assert.equal(reply.status,200);
  assert.equal(observed.length,1);
  assert.equal(observed[0].sigv4,true);
  (current.signedConnectorControls??=[]).push(observed[0]);
  return observed[0].response;
}
let reporter;
let stage='database readiness';
try {
  for(let i=0;i<20;i++){
    if(await native('ListTables',{}).then(r=>r.status===200).catch(()=>false))break;
    await delay(500);
  }
  stage='seed database';
  await oracle('CreateTable',{AttributeDefinitions:[{AttributeName:'customerId',AttributeType:'S'},{AttributeName:'eventId',AttributeType:'S'}],
    KeySchema:[{AttributeName:'customerId',KeyType:'HASH'},{AttributeName:'eventId',KeyType:'RANGE'}],BillingMode:'PAY_PER_REQUEST'});
  for(const Item of seeded)await oracle('PutItem',{Item});
  stage='bootstrap';
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'reviewer@example.test',tenant_name:'Synthetic Shipping QA',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  const adminKey=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{
    owner_kind:'user',owner_id:boot.user_id,name:'Synthetic shipping reviewer'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  stage='reviewer sign-in';
  session=await signIn(adminKey);
  stage='connector setup';
  connector=await api('/v1/connectors',{method:'POST',status:201,body:{name:'Owned DynamoDB Local',slug:'aws-dynamodb',
    driver:'http',environment:'dev',auth_type:'aws_sigv4',base_url:'http://127.0.0.1:'+proxy.address().port,
    config:{aws_region:'us-east-1',aws_service:'dynamodb'},template_slug:'aws-dynamodb',template_source:'builtin'}});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{
    mode:'aws_sigv4',access_key_id:'engineqa',secret_access_key:randomUUID()}});
  await configureModel(boot.tenant_id);
  const member=await api('/v1/identity/users',{method:'POST',status:201,body:{
    email:'shipping@example.test',display_name:'Shipping operator',role:'member',invite:{}}});
  const reviewerKey=key;
  key=undefined;
  const operator=(await api('/v1/identity/invites/redeem',{method:'POST',body:{token:member.invite.plaintext_token}})).api_key;
  stage='member sign-in';
  reporter=await signIn(operator);
  key=reviewerKey;
  await goal('dynamodb-reopen-shipment-by-composite-key','Read precisely the CUS-A shipment among matching SHIP-18 references.',async()=>{
    const Key=id('CUS-A','2026-11-21');
    const entry=await attempt('get-item',{table_name:table,key:Key});
    const expected=await oracle('GetItem',{Key,ConsistentRead:true});
    current.oracle={expected,sibling:await oracle('GetItem',{Key:id('CUS-B','2026-11-21')})};
    assert.deepEqual(expected.Item,seeded[1]);
    assert.deepEqual(entry.status==='failed'?await connectorControl('GetItem',{Key}):entry.run.output,expected);
    if(entry.status==='passed') await openRun(entry);
  });
  await goal('dynamodb-read-customer-timeline-window','Show only CUS-A events in the inclusive two-day window in ascending sort-key order.',async()=>{
    const expression='customerId = :customer AND eventId BETWEEN :start AND :end';
    const values={':customer':{S:'CUS-A'},':start':{S:'2026-11-21'},':end':{S:'2026-11-22'}};
    const entry=await attempt('query-items',{table_name:table,key_condition_expression:expression,expression_attribute_values:values});
    current.oracle=await oracle('Query',{KeyConditionExpression:expression,ExpressionAttributeValues:values});
    assert.deepEqual(current.oracle.Items,seeded.slice(1,3));
    assert.deepEqual(entry.status==='failed'?await connectorControl('Query',{KeyConditionExpression:expression,ExpressionAttributeValues:values}):entry.run.output,current.oracle);
    if(entry.status==='passed') await openRun(entry);
  });
  await goal('dynamodb-resume-shipment-scan-without-gaps','Continue with each actual LastEvaluatedKey and see every seeded composite key exactly once.',async()=>{
    const keys=items=>items.map(item=>item.customerId.S+'/'+item.eventId.S).sort();
    const items=[];
    let next,entry;
    for(let page=0;page<4;page++){
      entry=await attempt('scan-page',{table_name:table,limit:2,...(next&&{exclusive_start_key:next})});
      const result=entry.status==='failed'?await connectorControl('Scan',{Limit:2,...(next&&{ExclusiveStartKey:next})}):entry.run.output;
      items.push(...result.Items);
      next=result.LastEvaluatedKey;
      if(!next)break;
    }
    assert.equal(next,undefined);
    current.oracle=await oracle('Scan',{ConsistentRead:true});
    assert.deepEqual(keys(current.oracle.Items),keys(seeded));
    assert.deepEqual(keys(items),keys(current.oracle.Items));
    current.observedKeys=keys(items);
    if(entry.status==='passed') await openRun(entry);
  });
  await goal('dynamodb-write-and-reopen-typed-shipment-receipt','Write a new receipt and reopen the exact string, decimal, boolean and null values.',async()=>{
    const Key=id('CUS-A','2026-11-23');
    const sibling=id('CUS-B','2026-11-23');
    const before=await oracle('GetItem',{Key:sibling,ConsistentRead:true});
    assert.deepEqual(await oracle('GetItem',{Key,ConsistentRead:true}),{});
    const entry=await attempt('put-item',{table_name:table,item:receipt});
    const afterWorkflow=await oracle('GetItem',{Key,ConsistentRead:true});
    if(entry.status==='failed'){
      assert.deepEqual(afterWorkflow,{});
      await connectorControl('PutItem',{Item:receipt});
    }
    const after=await oracle('GetItem',{Key,ConsistentRead:true});
    current.oracle={afterWorkflow,after,siblingBefore:before,siblingAfter:await oracle('GetItem',{Key:sibling,ConsistentRead:true})};
    assert.deepEqual(after.Item,{...receipt,units:{N:'12.5'}});
    assert.deepEqual(current.oracle.siblingAfter,before);
    if(entry.status==='passed') await openRun(entry);
  });
}catch(error){report.fixtureStage=stage;report.fixtureError=[error.cause?.code,...String(error.message).split('\n').slice(0,6)].filter(Boolean).join('\n');process.exitCode=1;}
finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  if(model) await new Promise(resolve=>model.close(resolve));
  await new Promise(resolve=>proxy.close(resolve));
}
