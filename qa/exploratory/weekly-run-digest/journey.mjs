import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence } = process.env;
assert.equal(new URL(base).hostname,'127.0.0.1');
const report={release:PIN.tag,started:new Date().toISOString(),runs:[],wire:[]};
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

const {execFileSync,execFile}=await import('node:child_process');
const {promisify}=await import('node:util');
const call=promisify(execFile);
const stock=JSON.parse(readFileSync(process.env.QA_WEEKLY_SOLUTIONS)).find(row=>row.slug==='weekly-run-digest');
const recipient='ops@example.test',sender='reports@example.test';
const gmailToken=randomUUID();
const mail=[];
let historyKey;
const fixture=createServer(async(req,res)=>{
  const reply=(status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  const url=new URL(req.url,'http://127.0.0.1');
  try{
    if(req.method==='GET'&&url.pathname==='/inspect')return reply(200,mail);
    if(req.method==='GET'&&['/v1/executions','/v1/stats/executions'].includes(url.pathname)){
      const authenticated=req.headers.authorization==='Bearer '+historyKey;
      if(!authenticated)return reply(401,{error:'invalid history fixture credential'});
      const response=await fetch(base+url.pathname+url.search,{headers:{authorization:'Bearer '+historyKey}});
      const data=await response.json();
      report.wire.push({route:url.pathname,query:Object.fromEntries(url.searchParams),status:response.status,data});
      return reply(response.status,data);
    }
    if(req.method==='POST'&&url.pathname==='/gmail/v1/users/me/messages/send'){
      if(req.headers.authorization!=='Bearer '+gmailToken)return reply(401,{error:'invalid mailbox fixture credential'});
      let raw='';
      for await(const chunk of req)raw+=chunk;
      const bytes=Buffer.from(JSON.parse(raw).raw,'base64url');
      const parsed=JSON.parse(execFileSync('python3',['-c',`
import email,json,sys
import { PIN } from '../../release-pin.mjs';
from email import policy
msg=email.message_from_binary_file(sys.stdin.buffer,policy=policy.default)
body=msg.get_body(preferencelist=('html',))
print(json.dumps(dict(to=str(msg['To']),sender=str(msg['From']),subject=str(msg['Subject']),html=body.get_content())))
`],{input:bytes,encoding:'utf8'}));
      const id='synthetic-gmail-'+(mail.length+1);
      mail.push({id,...parsed});
      report.wire.push({route:url.pathname,status:200,id});
      return reply(200,{id});
    }
    return reply(404,{error:'unknown loopback route'});
  }catch(error){
    report.wire.push({route:url.pathname,status:500,error:String(error.message).split('\n')[0]});
    return reply(500,{error:'loopback fixture failed'});
  }
});
await new Promise(resolve=>fixture.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+fixture.address().port;
const inbox=async()=> (await fetch(origin+'/inspect')).json();
const rows=data=>data.items??data;
const keyFor=async id=>(await api('/v1/identity/api-keys',{method:'POST',status:201,body:{
  owner_kind:'user',owner_id:id,name:'Synthetic weekly digest operator'}})).plaintext_key;
async function connector(slug,path,token){
  const row=await api('/v1/connectors',{method:'POST',status:201,body:{
    name:'Synthetic '+slug,slug:'qa-'+slug,environment:'dev',driver:'http',auth_type:'bearer',
    base_url:origin+path,template_slug:slug,template_source:'builtin'}});
  await api('/v1/connectors/'+row.id+'/credentials',{method:'POST',status:201,body:{mode:'bearer',token}});
  return row.id;
}
async function grant(path,version,activation){
  const preview=await api(path+'/versions/'+version+'/authority-preview?environment=dev');
  const body={workflow_version_id:version,expected_manifest_digest:preview.digest,execution_environment:'dev',
    ...preview.suggested_bounds,max_runs:5,...(activation&&{activation:{expected_current_version_id:null}})};
  const response=await session.page.evaluate(async({path,body,csrf})=>{
    const reply=await fetch(path+'/execution-authorities',{method:'POST',headers:{
      'content-type':'application/json','x-subkit-csrf':csrf},body:JSON.stringify(body)});
    return {status:reply.status,data:await reply.json()};
  },{path,body,csrf:session.csrf});
  return {response,digest:preview.digest,issues:preview.manifest.issues,refusals:preview.request_refusals};
}
async function execute(workflow,authority,input){
  const launch=await api('/v1/executions',{...session,method:'POST',body:{source:'saved',workflow_id:workflow,
    input,execution_authority_id:authority,idempotency_key:randomUUID()}});
  const path='/v1/executions/'+launch.execution_id;
  let detail;
  for(let n=0;n<100;n++){
    detail=await api(path);
    if(['succeeded','failed','timed_out'].includes(detail.status))break;
    await delay(250);
  }
  const steps=rows(await api(path+'/steps')).map(step=>({key:step.step_key,status:step.status,
    output:step.output_preview,error:step.error}));
  return {id:launch.execution_id,detail,steps};
}
async function snapshot(name,path,testId){
  await session.page.goto(base+path);
  const locator=session.page.getByTestId(testId).first();
  await locator.waitFor({timeout:8000});
  await locator.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});
  return locator.innerText();
}
try{
  const boot=await api('/v1/bootstrap/complete',{method:'POST',body:{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'operator@example.test',tenant_name:'Synthetic Weekly Operations',llm_provider:'mock',llm_api_key:'mock'}});
  key=boot.api_key;
  historyKey=await keyFor(boot.user_id);
  session=await signIn(historyKey);
  await api('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}});
  const bindings={http:await connector('http','',historyKey),'google-gmail':await connector('google-gmail','/gmail/v1',gmailToken)};
  report.seed=[];
  for(const [name,shouldFail] of [['Warehouse intake',false],['Label reconciliation',true],['Dock dispatch',false],['Late transfer check',true]]){
    const definition={name,slug:name.toLowerCase().replaceAll(' ','-'),input_schema:{type:'object'},
      steps:[{kind:'transform',id:'check',language:'javascript',expression:shouldFail?
        'throw new Error("Synthetic reconciliation failed");':'return {complete:true};'}]};
    const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition}});
    const approved=await grant('/v1/workflows/'+draft.workflow_id,draft.version_id,true);
    assert.equal(approved.response.status,201,JSON.stringify(approved));
    const run=await execute(draft.workflow_id,approved.response.data.id,{});
    report.seed.push({name,shouldFail,...run});
    assert.equal(run.detail.status,shouldFail?'failed':'succeeded');
  }
  const pack=await api('/v1/recipe-packs/solutions');
  const recipe=pack.recipes.find(row=>row.recipe_slug===stock.slug);
  report.packWorkflow=recipe.workflow;
  for(const name of ['name','description','input_schema','trigger']) {
    assert.deepEqual(recipe.workflow[name],stock.workflow[name],name);
  }
  assert.equal(recipe.workflow.steps.length,stock.workflow.steps.length);
  for(const [index,step] of stock.workflow.steps.entries()) {
    for(const [name,value] of Object.entries(step)) {
      const resolved=name==='connector_id'?recipe.connectors.find(row=>row.placeholder===value)?.connector_id:null;
      assert.deepEqual(recipe.workflow.steps[index][name],resolved??value,step.id+'.'+name);
    }
  }
  report.before=rows(await api('/v1/executions?limit=100'));
  assert.equal(report.before.length,4);
  const cliArgs=['workflows','create','--from-recipe',stock.slug,
    '--bind','http='+bindings.http+',google-gmail='+bindings['google-gmail'],
    '--input',JSON.stringify({recipient,sender}),'--json'];
  const installOptions={encoding:'utf8',timeout:45000,
    env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:historyKey,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}};
  report.cli=[];
  async function install(args){
    try {
      const trace=await call(process.env.QA_HISTORY_CLI,args,installOptions);
      report.cli.push({args,status:0,...trace});
      return trace.stdout;
    }catch(error){
      report.cli.push({args,status:error.code,stdout:error.stdout,stderr:error.stderr});
      return null;
    }
  }
  const cli=await install(cliArgs)??await install([...cliArgs,'--skip-checks']);
  assert.ok(cli,'Stock recipe installation refused');
  const installed=JSON.parse(cli);
  const path='/v1/workflows/'+installed.id;
  const workflow=await api(path);
  const version=workflow.current_version_id;
  report.install={id:installed.id,version,mail:await inbox()};
  await session.page.goto(base+'/cockpit/workflows/'+installed.id);
  await session.page.getByText(stock.slug,{exact:true}).first().waitFor({timeout:10000});
  await session.page.screenshot({path:join(evidence,'installed.png')});
  const strip=session.page.getByTestId('workflow-status-strip');
  if(await strip.waitFor({timeout:5000}).then(()=>true,()=>false)){
    report.install.cockpit=await strip.innerText();
    await strip.screenshot({path:join(evidence,'stock-review.png')});
  }
  const approval=await grant(path,version,false);
  report.stock={approval:{...approval,response:{status:approval.response.status,code:approval.response.data.code,
    issues:approval.response.data.issues}}};
  let authority=approval.response.data.id;
  let testedVersion=version;
  let attempt=report.stock;
  if(approval.response.status!==201){
    const definition=structuredClone(stock.workflow);
    definition.slug=stock.slug;
    for(const step of definition.steps.filter(row=>row.kind==='request')){
      const binding=stock.required_connectors.find(row=>row.placeholder===step.connector_id);
      step.connector_id=bindings[binding.template];
      const variables=Object.fromEntries(Object.values(step.query??{})
        .filter(value=>value.startsWith('${')).map(value=>[value.slice(2,-1),{class:'timestamp'}]));
      if(step.id==='send_digest'){
        step.boundary={variables:{},max_body_bytes:16384,max_calls:1};
      }else{
        step.boundary={variables,max_body_bytes:0,max_calls:1};
      }
    }
    const draft=await api(path+'/draft',{method:'PUT',body:{expected_draft_version_id:null,
      expected_current_version_id:version,definition}});
    testedVersion=draft.version_id;
    const activation=await api(path+'/versions/'+testedVersion+'/authority-preview?environment=dev');
    const data=await session.page.evaluate(async({path,body,csrf})=>{
      const response=await fetch(path+'/activate-draft',{method:'POST',headers:{
        'content-type':'application/json','x-subkit-csrf':csrf},body:JSON.stringify(body)});
      return {status:response.status,data:await response.json()};
    },{path,csrf:session.csrf,body:{workflow_version_id:testedVersion,expected_current_version_id:version,
      execution_environment:'dev',expected_manifest_digest:activation.digest}});
    report.bounded={activation:data};
    attempt=report.bounded;
    assert.equal(data.status,200);
    await session.page.reload();
    if(await strip.waitFor({timeout:5000}).then(()=>true,()=>false)){
      attempt.reviewCockpit=await strip.innerText();
      await strip.screenshot({path:join(evidence,'bounded-review.png')});
    }
    const configured=await grant(path,testedVersion,false);
    attempt.approval=configured;
    assert.equal(configured.response.status,201,JSON.stringify(configured));
    authority=configured.response.data.id;
  }
  report.beforeDispatch=rows(await api('/v1/executions?limit=100'));
  attempt.run=await execute(installed.id,authority,{recipient,sender});
  attempt.mail=await inbox();
  attempt.cockpit=await snapshot('digest-history','/cockpit/runs/'+attempt.run.id,'run-detail-steps');
  assert.equal(attempt.run.detail.workflow_version_id,testedVersion);
  const window=attempt.run.steps.find(row=>row.key==='window')?.output;
  const expected=report.beforeDispatch.filter(row=>row.started_at>=window.from&&row.started_at<window.to);
  const failed=expected.filter(row=>['failed','timed_out'].includes(row.status));
  assert.equal(expected.filter(row=>row.source_kind==='saved').length,4);
  assert.equal(failed.length,2);
  attempt.expected={count:expected.length,failed:failed.length,labels:report.seed.filter(row=>row.shouldFail).map(row=>row.name),
    recipient,sender,subject:'Weekly run digest'};
  attempt.checks={succeeded:attempt.run.detail.status==='succeeded',singleMail:attempt.mail.length===1};
  const received=attempt.mail[0];
  if(received)Object.assign(attempt.checks,{recipient:received.to===recipient,sender:received.sender===sender,
    subject:received.subject===attempt.expected.subject,counts:received.html.includes(expected.length+' runs, '+failed.length+' failed.'),
    failureLabels:attempt.expected.labels.every(label=>received.html.includes('<li>'+label+': failed</li>')),
    excludesSuccess:report.seed.filter(row=>!row.shouldFail).every(row=>!received.html.includes(row.name))});
  const result=attempt.run.steps.find(row=>row.key==='result')?.output;
  attempt.checks.output=result?.total_runs===expected.length&&result?.failed_runs===failed.length&&result?.message_id===received?.id;
  attempt.checks.window=Date.parse(window.to)-Date.parse(window.from)===7*86400000;
  report.result=Object.values(attempt.checks).every(Boolean)?'passed':'discrepancy';
  if(report.result!=='passed')process.exitCode=1;
}catch(error){
  report.result='inconclusive';
  report.diagnostic=String(error.message).split('\n').slice(0,8).join('\n');
  process.exitCode=1;
}finally{
  report.finished=new Date().toISOString();
  writeFileSync(join(evidence,'result.json'),JSON.stringify(report,null,2)+'\n');
  await browser?.close();
  await new Promise(resolve=>fixture.close(resolve));
}
