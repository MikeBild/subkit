import {approveDraft,onEarlyStop,product,ProductDiscrepancy} from '../lib/recipe-approval.mjs';
import {fixtureWorkflow, fixturePath} from '../lib/recipe-fixture.mjs';
import {recipeJson, RecipeCliError} from '../lib/recipe-cli.mjs';
import assert from 'node:assert/strict';
import {account,wanted,unrelated,callSid,from,to,other,reminder,root} from "./fixture.mjs";
import {setTimeout as delay} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const base = new URL(process.env.QA_BASE);
const receiver = new URL(process.env.QA_RECEIVER);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(receiver.hostname, '127.0.0.1');
const releaseTag = process.env.QA_RELEASE_TAG;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const report = {release:releaseTag, started_at:new Date().toISOString(), provider:'simulated Twilio REST provider', cases:[], http:[]};
const originals = {};
const edited = {};
const save = () => {
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
  writeFileSync('evidence/recipes.json',JSON.stringify({originals,edited},null,2)+'\n');
};
let key;
const secrets = [process.env.QA_TWILIO_TOKEN, readFileSync('bootstrap-token','utf8')];
const redact = (value) => secrets.reduce((safe,secret) => safe.replaceAll(secret,'[redacted]'),String(value));
async function api(method,path,body,expected=200,credential=key) {
  const res = await fetch(new URL(path,base),{
    method, headers:{'content-type':'application/json',...(credential?{authorization:'Bearer '+credential}:{})},
    body:body===undefined?undefined:JSON.stringify(body), signal:AbortSignal.timeout(15000),
  });
  const result = await res.json().catch(()=>null);
  report.http.push({method,path,status:res.status,code:result?.code??null});
  assert.equal(res.status,expected,method+' '+path+' '+redact(JSON.stringify(result)).slice(0,500));
  return result;
}
function cli(args) {
  const res = spawnSync(process.env.QA_CLI,args,{
    encoding:'utf8',timeout:30000,env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',
    SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1',NO_COLOR:'1'},
  });
  return {exit:res.status, value:recipeJson(args,res), stderr:redact(res.stderr).trim().slice(0,400)};
}
const goals={
  'twilio-support-read-specific-delivery':'Find the intended delivery by exact SID, status and destination with same-day distractors.',
  'twilio-finance-reconcile-balance-currency':'Reconcile the exact balance and currency against an independent decimal ledger.',
  'twilio-send-one-unicode-reminder':'Accept one reminder with the exact encoded recipient and Unicode body, then reopen its execution.',
};
onEarlyStop(goals,(error)=>redact(error.stack??error).slice(0,1400),(rows,diagnostic)=>{
  report.harness_error=diagnostic;
  const known=new Set(report.cases.filter(({status})=>status).map(({id})=>id));
  report.cases=[...report.cases.filter(({status})=>status),...rows.filter(({id})=>!known.has(id))];
  save();
});
async function goal(id,fn) {
  const expected=goals[id];
  const caseRecord={id,expected,measurements:[]};
  report.cases.push(caseRecord);
  try {
    caseRecord.actual=await fn(caseRecord.measurements,caseRecord);
    caseRecord.shipped_provider_outcome=caseRecord.measurements.filter((row)=>row.variant==='shipped').map((row)=>({
      recipe:row.recipe,outcome:row.execution_outcome?.kind,provider_status:row.requests.map((request)=>request.status),
    }));
    caseRecord.status=caseRecord.product_discrepancy?'failed':caseRecord.shipped_provider_outcome.some((row)=>row.outcome!=='succeeded')
      ? 'passed_with_explicit_configuration' : 'passed';
    if(caseRecord.status==='failed')process.exitCode=1;
  } catch (error) {
    if (error instanceof RecipeCliError) caseRecord.cli_failure=error.message;
    caseRecord.diagnostic=redact(error.stack).replaceAll(base.origin,'[engine]').replaceAll(receiver.origin,'[provider]').replaceAll(new URL('.',import.meta.url).href,'[replay]/').replaceAll('growth@example.test','[growth member]').replaceAll('owner@example.test','[owner]').slice(0,1400);
    if (error instanceof ProductDiscrepancy) caseRecord.product_discrepancy=error.message;
    caseRecord.status=caseRecord.product_discrepancy?'failed':'needs_review';
    process.exitCode=1;
  } finally {
    save();
    console.log(id,caseRecord.status);
  }
}
function traffic() {
  return readFileSync('evidence/twilio-http.jsonl','utf8').trim().split('\n').map(JSON.parse);
}
async function provider(method,path,body,expected=200) {
  const res=await fetch(receiver.origin+path,{
    method,headers:{'content-type':'application/json',authorization:'Basic '+Buffer.from(account+':'+process.env.QA_TWILIO_TOKEN).toString('base64'),
    'x-qa-readback':'yes'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  assert.equal(res.status,expected);
  return res.json();
}
const boot=await api('POST','/v1/bootstrap/complete',{
  token:secrets[1],admin_email:'owner@example.test',tenant_name:'Synthetic Cedar Twilio',llm_provider:'mock',llm_api_key:'mock',
});
secrets.push(boot.api_key);
const fixture=await api('POST','/v1/identity/users',{email:'editor@example.test',display_name:'Synthetic Support Operator',role:'member',invite:{}},201,boot.api_key);
const member=await api('POST','/v1/identity/invites/redeem',{token:fixture.invite.plaintext_token});
key=member.api_key;
assert.equal((await api('GET','/v1/identity/whoami')).role_name,'member');
const connector=await api('POST','/v1/connectors',{
  name:'Synthetic Twilio',slug:'twilio',driver:'http',auth_type:'basic',environment:'dev',
  template_slug:'twilio',template_source:'builtin',base_url:receiver.href,
},201,boot.api_key);
await api('POST','/v1/connectors/'+connector.id+'/credentials',{mode:'basic',username:account,password:secrets[0]},201,boot.api_key);
const savedConnector=await api('GET','/v1/connectors/'+connector.id,undefined,200,boot.api_key);
assert.equal(savedConnector.slug,'twilio');
report.connector={slug:savedConnector.slug,template_slug:savedConnector.template_slug,environment:savedConnector.environment,
  static_headers:savedConnector.config?.static_headers??null,probe_headers:savedConnector.config?.probe_endpoint?.headers??null};
assert.equal(savedConnector.base_url,receiver.href);

const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
async function login(credential) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.route('**/*',(route)=>new URL(route.request().url()).origin===base.origin
    ?route.continue():route.abort());
  page.setDefaultTimeout(9000);
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(credential);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  const nav=page.getByTestId('nav-workflows').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.first().waitFor();
  return page;
}
report.egress_write = await api('PUT','/v1/settings/egress.mode',{value:'permissive'},200,boot.api_key);
for (let i=0;i<16;i++) {
  report.egress_setting = (await api('GET','/v1/settings/egress.mode',undefined,200,boot.api_key)).value;
  if (report.egress_setting==='permissive') break;
  await delay(1000);
}
const probe=await fetch(base.origin+'/v1/connectors/'+connector.id+'/test',{
  method:'POST',headers:{authorization:'Bearer '+boot.api_key,'content-type':'application/json'},body:'{}',
});
const probeBody=await probe.json();
report.connector_probe={http:probe.status,ok:probeBody.ok,detail:redact(probeBody.detail??'')};
save();
assert.equal(report.egress_setting,'permissive');
assert.equal(probeBody.ok,true,redact(probeBody.detail??''));
save();
const personal=await api('POST','/v1/identity/api-keys',{
  owner_kind:'user',owner_id:boot.user_id,name:'QA reviewer',
  expires_at:new Date(Date.now()+3600000).toISOString(),
},201,boot.api_key);
secrets.push(personal.plaintext_key);
const reviewer=await login(personal.plaintext_key);
async function screenshot(name) {
  await reviewer.screenshot({path:'evidence/'+name+'.png',animations:'disabled',
    mask:[reviewer.locator('input[name=api_key], [data-sensitive=true]'),reviewer.getByText(/@example\.test/).filter({visible:true})]});
}
async function workflow(slug, variant, edit, maxRuns = 1) {
  const recipe=await api('GET','/v1/connector-templates/twilio/recipes/'+slug);
  originals[slug]=recipe;
  const definition=fixtureWorkflow(recipe,savedConnector);
  if (edit) edit(definition.steps.find(step=>step.kind==='request'),definition);
  const identity='qa-twilio-'+slug+'-'+variant;
  const def={...definition,name:recipe.workflow.name+' '+variant,slug:identity};
  edited[identity]={base:slug,changed_steps:edit?definition.steps:null,workflow_name:def.name};
  const draft=await api('POST','/v1/workflows/drafts',{definition:def},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',undefined,200,boot.api_key);
  report.previews??=[];
  report.previews.push({slug,variant,eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues});
  const grant=preview.eligible_for_repeated_runs===true;
  const approval=await approveDraft(reviewer,{base:base.origin,draft,preview,grant,maxRuns,
    sent:()=>traffic().filter((event)=>event.surface==='engine').length,
    capture:()=>screenshot(slug+'-'+variant+'-approval')});
  report.http.push({surface:approval.surface,path:approval.endpoint,method:'POST',status:approval.status,code:approval.payload?.code??null});
  report.approvals??=[];
  report.approvals.push({slug,variant,mode:grant?'grant':'apply-only',surface:approval.surface,dialog_state:approval.dialogState,dialog:approval.dialog});
  assert.equal((await api('GET',path)).current_version_id,draft.version_id);
  return {...draft,definition,authority:grant?approval.payload.id:null,slug,variant};
}
async function run(workflow,input,measurements) {
  const offset=traffic().length;
  const requestStep=workflow.definition.steps.find(step=>step.kind==='request');
  const grantedWrite = workflow.authority && requestStep.method !== 'GET';
  if (workflow.variant!=='shipped'&&requestStep.method!=='GET') assert.ok(workflow.authority,
    'the configured write got no grant: '+JSON.stringify(report.previews.at(-1)).slice(0,500));
  const invoked=grantedWrite ? {value:await api('POST','/v1/executions',{
    source:'saved',workflow_id:workflow.workflow_id,input,execution_authority_id:workflow.authority,
  })} : cli(['workflows','run',workflow.workflow_id,'--input',JSON.stringify(input)]);
  const {exit,value,stderr}=invoked;
  assert.ok(value.execution_id,JSON.stringify({exit,value,stderr}).slice(0,500));
  const path='/v1/executions/'+value.execution_id;
  const row=await api('GET',path);
  const steps=await api('GET',path+'/steps');
  const step=steps.items.find((item)=>item.step_key===requestStep.id);
  const requests=traffic().slice(offset).filter((event)=>event.surface==='engine');
  const cliRead=cli(['executions','get',value.execution_id,'--json']);
  assert.equal(cliRead.value.id,row.id);
  assert.equal(cliRead.value.status,row.status);
  const actual={other_steps:steps.items.filter((item)=>item!==step).map(({step_key,status,output_preview,error})=>({step_key,status,output_preview,error})),recipe:workflow.slug,variant:workflow.variant,invocation:grantedWrite?'http-with-authority':'cli',
    cli_exit:exit,cli_stderr:stderr,cli_status:cliRead.value.status,cli_steps:value.steps,execution_outcome:row.outcome,execution_id:row.id,version:row.workflow_version_id,status:row.status,step_status:step?.status,
    step_output:step?.output_preview??value.steps?.[0]?.output??value.output,error:step?.error?.code??null,message:step?.error?.message??null,requests};
  measurements.push(actual);
  assert.equal(row.workflow_version_id,workflow.version_id);
  assert.deepEqual(row.input,input);
  return actual;
}
function bind(step, staticPath) {
  const path=fixturePath(step,savedConnector);
  step.path=staticPath??path;
  delete step.url;
  step.connector_id=connector.id;
  const variables=Object.fromEntries([...step.path.matchAll(/\$\{(input\.[a-z_]+)\}/g)]
    .map(([,name])=>[name,{class:'identifier'}]));
  step.boundary={variables,max_body_bytes:step.body?4096:0,max_calls:1};
}
function response(actual) {
  product(()=>assert.equal(actual.execution_outcome?.kind,'succeeded',JSON.stringify(actual).slice(0,900)));
  return actual.step_output;
}
async function compare(slug,input,measurements,staticPath) {
  const stock=await run(await workflow(slug,'shipped'),input,measurements);
  if(stock.requests.some((row)=>row.status===200||row.status===201)) return stock;
  return run(await workflow(slug,'bound',(step)=>bind(step,staticPath)),input,measurements);
}
const input={account_sid:account};
const ledger={support:{sid:wanted,status:'delivered',to},finance:{balance:'37.42',currency:'EUR'},
  reminder:{from,to,body:reminder}};
report.expectedLedger=ledger;
try{
  await goal('twilio-support-read-specific-delivery',async(m)=>{
    const messages=response(await compare('list-messages',input,m,root+'/Messages.json')).messages;
    const calls=response(await compare('list-calls',input,m,root+'/Calls.json')).calls;
    product(()=>{
      assert.deepEqual(messages?.map(row=>row.sid),[unrelated,wanted]);
      assert.equal(calls?.[0]?.sid,callSid);
      assert.equal(calls[0].to,other);
    });
    const found=messages.find(row=>row.sid===wanted);
    const read=response(await compare('get-message',{...input,sid:found.sid},m,root+'/Messages/'+wanted+'.json'));
    const observed=await provider('GET',root+'/Messages/'+wanted+'.json');
    product(()=>{
      assert.deepEqual(read,observed);
      assert.deepEqual({sid:read.sid,status:read.status,to:read.to},ledger.support);
    });
    return {message_count:messages.length,call_count:calls.length,selected:ledger.support};
  });
  await goal('twilio-finance-reconcile-balance-currency',async(m)=>{
    const actual=response(await compare('account-balance',input,m,root+'/Balance.json'));
    const observed=await provider('GET',root+'/Balance.json');
    product(()=>{
      assert.deepEqual(actual,observed);
      assert.deepEqual({balance:actual.balance,currency:actual.currency},ledger.finance);
    });
    return observed;
  });
  await goal('twilio-send-one-unicode-reminder',async(m)=>{
    const request={...input,From:from,To:to,Body:reminder};
    const destination=root+'/Messages.json';
    const result=await compare('send-sms',request,m,destination);
    const shipped=m.find(row=>row.variant==='shipped');
    if(result!==shipped) product(()=>{
      assert.equal(shipped.execution_outcome?.kind,'held');
      assert.deepEqual(shipped.requests,[]);
    });
    const sent=response(result);
    product(()=>assert.deepEqual(result.requests.map(({method,path,status,form})=>({method,path,status,form})),
      [{method:'POST',path:destination,status:201,form:[['From',from],['To',to],['Body',reminder]]}]));
    const retained=await provider('GET',root+'/Messages/'+result.requests[0].sid+'.json');
    product(()=>{
      assert.deepEqual({to:retained.to,from:retained.from,body:retained.body},ledger.reminder);
      assert.deepEqual(sent,retained);
      assert.equal(traffic().filter(({method,path})=>method==='POST'&&path===destination).length,1);
    });
    await reviewer.goto(base.origin+'/cockpit/runs/'+result.execution_id);
    const detail=reviewer.getByTestId('run-detail-body');
    await detail.waitFor();
    await reviewer.getByTestId('run-detail-steps').waitFor();
    const reopened=await detail.innerText();
    assert.match(reopened,/succeeded|completed|successful/i);
    await screenshot('reminder-reopened');
    return {restored:retained,variant:result.variant};
  });
} finally {
  report.finished_at=new Date().toISOString();
  save();
  await browser.close();
}
