import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const {QA_BASE: base, QA_FIRST_OUTPUT: evidence, QA_SQS_ORIGIN: nativeOrigin} = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const report={release:process.env.QA_RELEASE_TAG,started:new Date().toISOString(),cases:[]};
let key,browser,session,model,invocation;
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
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(15000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return { page, csrf };
}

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
    const meta = { id: 'sqs-control-model', created: 1, model: body.model };
    const content = call ? null : 'Synthetic queue operation finished.';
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
    if (readFileSync('engine.log', 'utf8').split('\n').some(line => {
      try { const event = JSON.parse(line); return event.action === 'revision.applied' && event.revision === revision; }
      catch { return false; }
    })) break;
    await pause(250);
  }
  const page = session.page;
  const member = await api('/v1/identity/users', { method: 'POST', status: 201, body: {
    email: 'queue-operator@example.test', display_name: 'Synthetic queue operator', role: 'member', invite: {},
  } });
  const priorKey = key;
  key = undefined;
  try {
    key = (await api('/v1/identity/invites/redeem', { method: 'POST', body: { token: member.invite.plaintext_token } })).api_key;
    const memberSession = await signIn();
    await page.close();
    session = memberSession;
  } finally { key = priorKey; }

}
const vis=15;
const observations=[];
const operations=['send-message','receive-messages','delete-message'];
const recipes=new Map();
const pinned=JSON.parse(readFileSync(new URL('./stock-v12.1.6.json',import.meta.url)));
const assets=process.env.QA_SQS_IMAGE_RECEIPT;
report.provider={type:'ElasticMQ native, SQS JSON protocol',image:JSON.parse(readFileSync(assets)),visibility_seconds:vis};
report.recipes=[];
report.attempts=[];
const hash=value=>createHash('sha256').update(value).digest('hex');
const credentialId='demo'+randomUUID().replaceAll('-','');
const credentialSecret='loopback'+randomUUID().replaceAll('-','');
const safe=(key,value)=>/receipt.?handle/i.test(key)&&typeof value==='string'?'sha256:'+hash(value):value;
function snapshot(){
  writeFileSync(join(evidence,'business-receipt.json'),JSON.stringify({...report,observations},safe,2)+'\n');
}
assert.equal(new URL(nativeOrigin).hostname,'127.0.0.1');
const proxy=createServer(async(req,res)=>{
  const op=String(req.headers['x-amz-target']??'');
  if(req.method!=='POST'||req.url!=='/'||!/^AmazonSQS\.(SendMessage|ReceiveMessage|DeleteMessage|ListQueues)$/.test(op)){
    res.writeHead(400).end('{}');
    return;
  }
  let raw='';
  for await(const chunk of req) raw+=chunk;
  try{
    const payload=JSON.parse(raw||'{}');
    const authorization=String(req.headers.authorization??'');
    const signing=authorization.match(/^AWS4-HMAC-SHA256 Credential=([^/]+)\/\d{8}\/([^/]+)\/([^/]+)\/aws4_request,/);
    const signed=Boolean(signing&&signing[1]===credentialId&&signing[2]==='us-east-1'&&signing[3]==='sqs'&&req.headers['x-amz-date']);
    const source=req.headers['user-agent']?.startsWith('curl/')?'independent signed HTTP':'engine';
    const auth={present:Boolean(authorization),aws4_scope:signing?{region:signing[2],service:signing[3]}:null,
      expected_access_key:Boolean(signing&&signing[1]===credentialId),has_amz_date:Boolean(req.headers['x-amz-date'])};
    const strict=op.endsWith('.ListQueues') || new URL(payload.QueueUrl).pathname.split('/').at(-1).startsWith('auth-');
    if(strict&&!signed){
      const response={__type:'MissingAuthenticationToken',message:'Fixture requires connector-shaped SigV4 headers'};
      observations.push({source,at:new Date().toISOString(),operation:op.split('.')[1],signed,auth,
        strict,http:403,forwarded:false,request:payload,response});
      res.writeHead(403,{'content-type':'application/x-amz-json-1.0'}).end(JSON.stringify(response));
      return;
    }
    const upstream=await fetch(nativeOrigin+'/',{method:'POST',redirect:'error',
      headers:{'content-type':'application/x-amz-json-1.0','x-amz-target':op},body:raw,signal:AbortSignal.timeout(16000)});
    const body=await upstream.text();
    observations.push({source,at:new Date().toISOString(),operation:op.split('.')[1],signed,auth,strict,http:upstream.status,forwarded:true,
      request:payload,response:JSON.parse(body||'{}')});
    res.writeHead(upstream.status,{'content-type':'application/x-amz-json-1.0'}).end(body);
  }catch{res.writeHead(502).end('{}');}
});
await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+proxy.address().port;

async function native(operation,request){
  const res=await fetch(nativeOrigin+'/',{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{'content-type':'application/x-amz-json-1.0','x-amz-target':'AmazonSQS.'+operation},body:JSON.stringify(request)});
  const bytes=await res.text();
  const response=JSON.parse(bytes||'{}');
  observations.push({source:'independent ElasticMQ API',at:new Date().toISOString(),operation,http:res.status,request,response});
  assert.ok(res.ok,operation+' provider HTTP '+res.status);
  return response;
}
async function queue(name){
  const {QueueUrl}=await native('CreateQueue',{QueueName:name,Attributes:{VisibilityTimeout:String(vis)}});
  const url=origin+new URL(QueueUrl).pathname;
  const attrs=await attributes(url);
  assert.equal(attrs.VisibilityTimeout,String(vis));
  return url;
}
async function attributes(QueueUrl){
  return (await native('GetQueueAttributes',{QueueUrl,AttributeNames:['All']})).Attributes;
}
const messages=reply=>reply?.Messages??[];
function count(attrs,visible,inflight){
  assert.equal(Number(attrs.ApproximateNumberOfMessages),visible);
  assert.equal(Number(attrs.ApproximateNumberOfMessagesNotVisible),inflight);
}
function find(value,name){
  if(!value||typeof value!=='object') return undefined;
  if(Object.hasOwn(value,name)) return value[name];
  return Object.values(value).map(child=>find(child,name)).find(x=>x!==undefined);
}

async function publish(slug,variant,connector,admin){
  const original=recipes.get(slug);
  const def=structuredClone(original);
  def.slug='qa-sqs-'+variant+'-'+slug;
  const step=def.steps[0];
  if(variant==='configured'){
    delete step.url;
    step.path='/';
    step.connector_id=connector;
    step.boundary={variables:{},max_body_bytes:4096,max_calls:1};
    if(slug==='delete-message') step.boundary.destructive=true;
  }
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:def}});
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  await api(path+'/activate-draft',{...admin,method:'POST',body:{workflow_version_id:draft.version_id,
    expected_manifest_digest:preview.digest,execution_environment:'dev',expected_current_version_id:null}});
  return {slug:def.slug,id:draft.workflow_id,version:draft.version_id,definition:def,
    preview_issues:preview.manifest.issues};
}
let number=0;
async function invoke(workflow,args,assertion){
  const offset=observations.length;
  const seq=++number;
  const marker='queue-'+randomUUID().slice(0,8);
  invocation={marker,tool:'wf_'+workflow.slug,args,modelEvents:[]};
  const page=session.page;
  const receipt={workflow:workflow.slug,assertion,input:args};
  report.attempts.push(receipt);
  try{
    const earlier=await api('/v1/executions?workflow_id='+workflow.id);
    const ids=new Set((earlier.items??earlier).map(v=>v.execution_id??v.id));
    await page.goto(base+'/cockpit/chat/new');
    await page.getByTestId('chat-composer-input').fill('Run this synthetic queue operation. Reference '+marker);
    await page.getByTestId('chat-composer-submit').click();
    const allow=page.getByRole('button',{name:'Run once',exact:true}).first();
    if(await allow.waitFor({timeout:5000}).then(()=>true,()=>false)){
      assert.equal(observations.slice(offset).filter(x=>x.source==='engine').length,0,'Provider called before approval');
      await page.screenshot({path:join(evidence,`run-${seq}-approval.png`)});
      const [decision]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&/\/elicitations\/[^/]+\/respond$/.test(new URL(r.url()).pathname)),allow.click()]);
      receipt.approval_http=decision.status();
      assert.equal(receipt.approval_http,200);
    }
    for(let n=0;n<40;n++){
      const list=await api('/v1/executions?workflow_id='+workflow.id);
      const row=(list.items??list).find(v=>!ids.has(v.execution_id??v.id)&&
        ['failed','succeeded','timed_out','aborted'].includes(v.status)&&v.hold_writes!==true);
      if(row){
        const path='/v1/executions/'+(row.execution_id??row.id);
        const [detail,steps]=await Promise.all([api(path),api(path+'/steps')]);
        receipt.execution={id:detail.id,status:detail.status,outcome:detail.outcome,caller:detail.caller,steps:steps.items??steps};
        assert.equal(detail.workflow_version_id,workflow.version);
        await page.goto(base+'/cockpit/runs/'+detail.id);
        await page.getByTestId('run-detail-steps').waitFor();
        receipt.cockpit=(await page.getByTestId('run-detail-steps').innerText()).slice(0,750);
        await page.screenshot({path:join(evidence,`run-${seq}-result.png`)});
        break;
      }
      await pause(250);
    }
  }catch(error){receipt.error=String(error.message).split('\n')[0];}
  receipt.calls=observations.slice(offset).filter(x=>x.source==='engine');
  receipt.model=invocation.modelEvents;
  snapshot();
  return receipt;
}

function successful(run,operation){
  assert.equal(run.approval_http,200,'Missing normal Cockpit one-time approval');
  assert.equal(run.execution?.outcome?.kind,'succeeded',JSON.stringify(run.execution?.outcome));
  assert.equal(run.calls.length,1);
  assert.equal(run.calls[0].operation,operation);
  assert.equal(run.calls[0].forwarded,true);
  assert.equal(run.calls[0].http,200);
  return run.calls[0].response;
}
async function goal(id,variant,fn){
  const row={id,variant,status:'inconclusive'};
  report.cases.push(row);
  try{await fn(row);row.status='passed';}
  catch(error){row.error=String(error.message).split('\n')[0];}
  snapshot();
  return row.status==='passed';
}

async function cohort(variant,flows){
  let target=await queue('delivery-'+variant);
  const archive=await queue('archive-'+variant);
  let job,claimed,claimedAt;
  const dispatch=await goal('sqs-dispatch-one-work-item-to-intended-queue',variant,async row=>{
    row.before=[await attributes(target),await attributes(archive)];
    row.before.forEach(a=>count(a,0,0));
    const run=await invoke(flows[0],{queue_url:target,message_body:'Dispatch job A'},'dispatch once');
    row.run=run.execution?.id;
    row.after=[await attributes(target),await attributes(archive)];
    const answer=successful(run,'SendMessage');
    job=answer.MessageId;
    row.sigv4Headers=run.calls[0].signed;
    row.messageId=job;
    assert.ok(job);
    assert.equal(find(run.execution.steps,'MessageId'),job);
    count(row.after[0],1,0);
    count(row.after[1],0,0);
  });
  if(!dispatch){
    target=await queue('native-seeded-'+variant);
    job=(await native('SendMessage',{QueueUrl:target,MessageBody:'Direct fallback job '+variant})).MessageId;
  }
  const early=()=>native('ReceiveMessage',{QueueUrl:target,MaxNumberOfMessages:10,WaitTimeSeconds:0});
  const got=await goal('sqs-claim-unacked-job-redelivered-after-visibility',variant,async row=>{
    const run=await invoke(flows[1],{queue_url:target,max_messages:1},'claim without acknowledgment');
    row.run=run.execution?.id;
    row.sigv4Headers=run.calls[0]?.signed;
    claimed=messages(successful(run,'ReceiveMessage'))[0];
    assert.ok(claimed?.ReceiptHandle);
    assert.equal(claimed.MessageId,job);
    assert.equal(find(run.execution.steps,'MessageId'),job);
    claimedAt=Date.parse(run.calls[0].at);
    row.inFlight=await attributes(target);
    count(row.inFlight,0,1);
    row.beforeDeadlineMs=Date.now()-claimedAt;
    assert.ok(row.beforeDeadlineMs<vis*1000,'Independent poll missed the before-timeout window');
    assert.deepEqual(messages(await early()),[]);
    await pause(Math.max(0,claimedAt+vis*1000+700-Date.now()));
    const retry=await invoke(flows[1],{queue_url:target,max_messages:1},'reclaim after visibility');
    row.redeliveryRun=retry.execution?.id;
    const redelivery=messages(successful(retry,'ReceiveMessage'))[0];
    const handle=find(retry.execution.steps,'ReceiptHandle');
    assert.equal(redelivery?.MessageId,job);
    assert.notEqual(redelivery.ReceiptHandle,claimed.ReceiptHandle);
    assert.equal(find(retry.execution.steps,'MessageId'),job);
    assert.equal(handle,redelivery.ReceiptHandle,'Receipt handle did not reach workflow step output');
    claimed=redelivery;
    claimedAt=Date.parse(retry.calls[0].at);
    row.redelivered={messageId:job,newHandle:true};
  });
  await goal('sqs-complete-only-claimed-job-preserve-pending-sibling',variant,async row=>{
    assert.ok(got,'No verified product receipt available for completion');
    const sibling=(await native('SendMessage',{QueueUrl:target,MessageBody:'Dispatch job B'})).MessageId;
    const run=await invoke(flows[2],{queue_url:target,receipt_handle:claimed.ReceiptHandle},'complete selected job');
    row.run=run.execution?.id;
    row.sigv4Headers=run.calls[0]?.signed;
    row.sibling=sibling;
    successful(run,'DeleteMessage');
    assert.ok(Date.parse(run.calls[0].at)-claimedAt<vis*1000,'Completion occurred after receipt visibility expired');
    await pause(Math.max(0,claimedAt+vis*1000+700-Date.now()));
    const remaining=messages(await early());
    row.remaining=remaining.map(v=>({id:v.MessageId,body:v.Body}));
    assert.deepEqual(row.remaining,[{id:sibling,body:'Dispatch job B'}]);
    count(await attributes(archive),0,0);
  });
}

async function credentialedBoundary(variant,flows){
  const target=await queue('auth-'+variant);
  const candidate=(await native('SendMessage',{QueueUrl:target,MessageBody:'Auth control pending job'})).MessageId;
  const claimed=messages(await native('ReceiveMessage',{QueueUrl:target,MaxNumberOfMessages:1}))[0];
  assert.equal(claimed.MessageId,candidate);
  await native('SendMessage',{QueueUrl:target,MessageBody:'Auth control sibling pending'});
  count(await attributes(target),1,1);
  const args=[
    {queue_url:target,message_body:'Credentialed dispatch'},
    {queue_url:target,max_messages:1},
    {queue_url:target,receipt_handle:claimed.ReceiptHandle},
  ];
  for(let i=0;i<flows.length;i++){
    const run=await invoke(flows[i],args[i],'credentialed '+variant+' '+operations[i]);
    report.auth_boundary.push({recipe:operations[i],variant,run:run.execution?.id,approval_http:run.approval_http,
      outcome:run.execution?.outcome?.kind,calls:run.calls});
  }
  const attrs=await attributes(target);
  assert.equal(Number(attrs.ApproximateNumberOfMessages)+Number(attrs.ApproximateNumberOfMessagesNotVisible),2);
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:process.env.QA_FIRST_BOOTSTRAP,
    admin_email:'queue-admin@example.test',tenant_name:'Synthetic SQS operations',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  key=(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{
    owner_kind:'user',owner_id:boot.user_id,name:'Synthetic queue owner'}})).plaintext_key;
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  session=await signIn();
  const connector=await api('/v1/connectors',{method:'POST',status:201,body:{
    name:'Synthetic ElasticMQ SQS',slug:'aws-sqs',template_slug:'aws-sqs',template_source:'builtin',
    driver:'http',auth_type:'aws_sigv4',environment:'dev',base_url:origin,
    config:{aws_service:'sqs',aws_region:'us-east-1',probe_endpoint:{method:'POST',path:'/',
      headers:{'x-amz-target':'AmazonSQS.ListQueues','content-type':'application/x-amz-json-1.0'}}},
  }});
  await api('/v1/connectors/'+connector.id+'/credentials',{method:'POST',status:201,body:{
    mode:'aws_sigv4',access_key_id:credentialId,secret_access_key:credentialSecret}});
  for(const slug of operations){
    const {version,workflow}=await api('/v1/connector-templates/aws-sqs/recipes/'+slug);
    assert.deepEqual({slug,version,workflow},pinned.find(item=>item.slug===slug));
    recipes.set(slug,workflow);
    report.recipes.push({slug,version,sha256:hash(JSON.stringify(workflow)),workflow});
  }
  await configureModel(boot.tenant_id);
  const admin=await signIn();
  const providerControl=await queue('provider-control');
  const sent=await native('SendMessage',{QueueUrl:providerControl,MessageBody:'Provider control'});
  const received=messages(await native('ReceiveMessage',{QueueUrl:providerControl,MaxNumberOfMessages:1}));
  assert.equal(received[0].MessageId,sent.MessageId);
  await native('DeleteMessage',{QueueUrl:providerControl,ReceiptHandle:received[0].ReceiptHandle});
  count(await attributes(providerControl),0,0);
  await promisify(execFile)('curl',['--noproxy','*','--max-time','8','-fsS','--aws-sigv4','aws:amz:us-east-1:sqs',
    '--user',credentialId+':'+credentialSecret,'-H','content-type: application/x-amz-json-1.0','-H','x-amz-target: AmazonSQS.ListQueues',
    '--data','{}',origin+'/'],{encoding:'utf8'}).catch(()=>{
    throw new Error('Independent signed ListQueues control did not reach ElasticMQ');
  });
  report.signer_control={status:observations.at(-1)?.http,auth:observations.at(-1)?.auth};
  report.auth_boundary=[];
  for(const variant of ['stock','configured']){
    const flows=[];
    for(const slug of operations) flows.push(await publish(slug,variant,connector.id,admin));
    (report.workflows??=[]).push(...flows);
    await credentialedBoundary(variant,flows);
    if(variant==='stock')await cohort(variant,flows);
  }
  if(report.cases.some(c=>c.status!=='passed') || report.auth_boundary.some(row=>row.outcome!=='succeeded')) process.exitCode=1;
}catch(error){
  report.error=String(error.message).split('\n')[0];
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  snapshot();
  await browser?.close();
  model?.close();
  proxy.close();
}
