import {observeApproval} from '../lib/recipe-approval.mjs';
import {fixtureWorkflow, fixturePath} from '../lib/recipe-fixture.mjs';
import {recipeJson} from '../lib/recipe-cli.mjs';
import assert from 'node:assert/strict';
import {createDecipheriv} from "node:crypto";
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
const report = {release:releaseTag, started_at:new Date().toISOString(), provider:'simulated Intercom REST provider', cases:[], http:[]};
const originals = {};
const edited = {};
const save = () => {
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
  writeFileSync('evidence/recipes.json',JSON.stringify({originals,edited},null,2)+'\n');
};
let key;
const secrets = [process.env.QA_INTERCOM_TOKEN, readFileSync('bootstrap-token','utf8')];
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
async function goal(id,expected,fn) {
  const caseRecord={id,expected,measurements:[]};
  report.cases.push(caseRecord);
  try {
    caseRecord.actual=await fn(caseRecord.measurements,caseRecord);
    caseRecord.shipped_provider_outcome=caseRecord.measurements.filter((row)=>row.variant==='shipped').map((row)=>({
      recipe:row.recipe,outcome:row.execution_outcome?.kind,provider_status:row.requests.map((request)=>request.status),
    }));
    caseRecord.status=caseRecord.shipped_provider_outcome.some((row)=>row.outcome!=='succeeded')
      ? 'passed_with_explicit_configuration' : 'passed';
  } catch (error) {
    caseRecord.diagnostic=redact(error.stack).replaceAll(base.origin,'[engine]').replaceAll(receiver.origin,'[provider]').replaceAll(new URL('.',import.meta.url).href,'[replay]/').replaceAll('growth@example.test','[growth member]').replaceAll('owner@example.test','[owner]').slice(0,1400);
    caseRecord.status=caseRecord.product_discrepancy?'failed':'needs_review';
    process.exitCode=1;
  } finally {
    save();
    console.log(id,caseRecord.status);
  }
}
function traffic() {
  return readFileSync('evidence/intercom-http.jsonl','utf8').trim().split('\n').map(JSON.parse);
}
async function provider(method,path,body,expected=200) {
  const res=await fetch(receiver.origin+path,{
    method,headers:{'content-type':'application/json',authorization:'Bearer '+process.env.QA_INTERCOM_TOKEN,
    'x-qa-readback':'yes'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  assert.equal(res.status,expected);
  return res.json();
}
const boot=await api('POST','/v1/bootstrap/complete',{
  token:secrets[1],admin_email:'owner@example.test',tenant_name:'Synthetic Cedar Intercom',llm_provider:'mock',llm_api_key:'mock',
});
secrets.push(boot.api_key);
const fixture=await api('POST','/v1/identity/users',{email:'editor@example.test',display_name:'Synthetic Support Operator',role:'member',invite:{}},201,boot.api_key);
const member=await api('POST','/v1/identity/invites/redeem',{token:fixture.invite.plaintext_token});
key=member.api_key;
const supportKey=key;
const growthInvite=await api('POST','/v1/identity/users',{email:'growth@example.test',display_name:'Synthetic Growth Operator',role:'member',invite:{}},201,boot.api_key);
const growthKey=(await api('POST','/v1/identity/invites/redeem',{token:growthInvite.invite.plaintext_token})).api_key;
secrets.push(growthKey);
secrets.push(key);
report.operator_roles={support:(await api('GET','/v1/identity/whoami')).role_name,growth:(await api('GET','/v1/identity/whoami',undefined,200,growthKey)).role_name};
const connector=await api('POST','/v1/connectors',{
  name:'Synthetic Intercom',slug:'intercom',driver:'http',auth_type:'bearer',environment:'dev',
  template_slug:'intercom',template_source:'builtin',base_url:receiver.href,
},201,boot.api_key);
await api('POST','/v1/connectors/'+connector.id+'/credentials',{mode:'bearer',token:secrets[0]},201,boot.api_key);
assert.deepEqual(report.operator_roles,{support:'member',growth:'member'});
const savedConnector=await api('GET','/v1/connectors/'+connector.id,undefined,200,boot.api_key);
assert.equal(savedConnector.slug,'intercom');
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
async function workflow(slug, variant, edit) {
  const recipe=await api('GET','/v1/connector-templates/intercom/recipes/'+slug);
  originals[slug]=recipe;
  const definition=fixtureWorkflow(recipe,savedConnector);
  if (edit) edit(definition.steps[0],definition);
  const identity='qa-intercom-'+slug+'-'+variant;
  const def={...definition,name:recipe.workflow.name+' '+variant,slug:identity};
  edited[identity]={base:slug,changed_steps:edit?definition.steps:null,workflow_name:def.name};
  const draft=await api('POST','/v1/workflows/drafts',{definition:def},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',undefined,200,boot.api_key);
  report.previews??=[];
  report.previews.push({slug,variant,eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues});
  await reviewer.goto(base.origin+'/cockpit/workflows/'+draft.workflow_id+'#workflow-automation');
  const affordance=reviewer.getByTestId('workflow-automation').getByRole('button',{name:/approve/i}).first();
  await affordance.click();
  const sheet=reviewer.getByTestId('authority-grant-dialog');
  await sheet.waitFor();
  const grant=preview.eligible_for_repeated_runs===true;
  const button = reviewer.getByTestId(grant?'authority-grant-confirm':'authority-activate-only');
  await observeApproval(reviewer,preview,grant,'button',()=>button.filter({visible:true}).first().waitFor());
  const endpoint=grant?'/execution-authorities':'/activate-draft';
  const visibleText=await sheet.innerText();
  await screenshot(slug+'-'+variant+'-approval');
  const [approval]=await Promise.all([
    observeApproval(reviewer,preview,grant,'response',()=>reviewer.waitForResponse((r)=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+endpoint)),
    observeApproval(reviewer,preview,grant,'click',()=>button.filter({visible:true}).first().click()),
  ]);
  const payload=await approval.json();
  report.http.push({surface:'cockpit',path:path+endpoint,method:'POST',status:approval.status(),code:payload.code??null});
  report.approvals??=[];
  report.approvals.push({slug,variant,mode:grant?'grant':'apply-only',dialog:visibleText.slice(0,1500)});
  assert.ok(approval.ok(),JSON.stringify(payload).slice(0,500));
  assert.equal((await api('GET',path)).current_version_id,draft.version_id);
  return {...draft,definition,authority:grant?payload.id:null,slug,variant};
}
async function run(workflow,input,measurements) {
  const offset=traffic().length;
  const grantedWrite = workflow.authority && workflow.definition.steps[0].method !== 'GET';
  const invoked=grantedWrite ? {value:await api('POST','/v1/executions',{
    source:'saved',workflow_id:workflow.workflow_id,input,execution_authority_id:workflow.authority,
  })} : cli(['workflows','run',workflow.workflow_id,'--input',JSON.stringify(input)]);
  const {exit,value,stderr}=invoked;
  assert.ok(value.execution_id,JSON.stringify({exit,value,stderr}).slice(0,500));
  const path='/v1/executions/'+value.execution_id;
  const row=await api('GET',path);
  const steps=await api('GET',path+'/steps');
  const step=steps.items.find((item)=>item.step_key===workflow.definition.steps[0].id);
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
  assert.equal(actual.execution_outcome?.kind,'succeeded',JSON.stringify(actual).slice(0,900));
  return actual.step_output?.body??actual.step_output;
}
async function compare(slug,input,measurements,staticPath) {
  const stock=await run(await workflow(slug,'shipped'),input,measurements);
  if(stock.requests.some((row)=>row.status===200)) return stock;
  return run(await workflow(slug,'bound',(step)=>bind(step,staticPath)),input,measurements);
}
function workflowState(id) {
  assert.match(id,/^[0-9a-f-]{36}$/);
  const stateKey='last_nurture_sent_for';
  const query=`SELECT tenant_id,encode(ciphertext,'hex'),encode(iv,'hex'),encode(auth_tag,'hex')
    FROM workflow_run_state WHERE workflow_id='${id}' AND key='${stateKey}'`;
  const database=spawnSync('docker',['exec',process.env.QA_POSTGRES_ID,'psql','-XAt','-U','subkit','-d','subkit','-c',query],
    {encoding:'utf8',timeout:8000});
  assert.equal(database.status,0,'Scoped fixture state readback failed');
  if (!database.stdout.trim()) return {present:false,value:null};
  const [tenant,ciphertext,iv,tag]=database.stdout.trim().split('|');
  const decipher=createDecipheriv('aes-256-gcm',Buffer.from(readFileSync('state-readback-key','utf8'),'hex'),Buffer.from(iv,'hex'));
  decipher.setAAD(Buffer.from(`${tenant}:${id}:${stateKey}`));
  decipher.setAuthTag(Buffer.from(tag,'hex'));
  return {present:true,value:JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext,'hex')),decipher.final()]).toString())};
}
const nurture='trial-nurture-day-1-3-7-14-via-state';
try {
  await goal('intercom-support-triage-correct-thread','Disambiguate two same-name contacts, reply once as the expected provider admin, and leave the other thread unchanged.',async(m)=>{
    assert.equal(key,supportKey);
    const contacts=response(await compare('list-contacts',{},m)).data;
    assert.deepEqual(contacts.map(({id,name})=>({id,name})),[
      {id:'contact-copper',name:'Robin Smith'},{id:'contact-cedar',name:'Robin Smith'},
    ]);
    const chosen=contacts.find((contact)=>contact.email==='robin@cedar.example.test');
    const selected=response(await compare('get-contact',{contact_id:chosen.id},m));
    assert.deepEqual(selected,await provider('GET','/contacts/contact-cedar'));
    const threads=response(await compare('list-conversations',{},m)).conversations;
    const intended=threads.find((thread)=>thread.contacts.contacts.some(({id})=>id===selected.id));
    assert.equal(intended.id,'thread-cedar');
    assert.equal(intended.title,'Cedar invoice question');
    const otherBefore=await provider('GET','/conversations/thread-copper');
    const before=await provider('GET','/conversations/thread-cedar');
    assert.equal(before.conversation_parts.total_count,0);
    const body='Use the November Cedar invoice.';
    const reply=await compare('reply-to-conversation',{conversation_id:intended.id,admin_id:'admin-42',body},m,'/conversations/thread-cedar/reply');
    const after=await provider('GET','/conversations/thread-cedar');
    const otherAfter=await provider('GET','/conversations/thread-copper');
    assert.deepEqual(response(reply),after);
    assert.deepEqual(after.conversation_parts.conversation_parts.map(({author,body})=>({author,body})),[
      {author:{type:'admin',id:'admin-42'},body:'<p>'+body+'</p>'},
    ]);
    assert.deepEqual(otherAfter,otherBefore);
    assert.equal(traffic().filter(({pathname,status})=>pathname.endsWith('/reply')&&status===200).length,1);
    return {contact:selected,chosen_thread:intended.id,before,after,other_before:otherBefore,other_after:otherAfter};
  });
  key=growthKey;
  await goal('intercom-returning-cohort-watermark','Run the same recipe twice on a returning cohort, preserve the recipe outcomes, and independently read the response-date watermark.',async(m,record)=>{
    let active=await workflow(nurture,'shipped');
    let first=await run(active,{},m);
    if(!first.requests.some((row)=>row.status===200)) {
      active=await workflow(nurture,'bound',(step)=>bind(step));
      first=await run(active,{},m);
    }
    const firstState=workflowState(active.workflow_id);
    const second=await run(active,{},m);
    const secondState=workflowState(active.workflow_id);
    const originals=[first,second];
    const observations=(runs)=>runs.map((iteration)=>({
      provider_date:iteration.requests.find(({pathname})=>pathname==='/contacts')?.date??null,
      contact_ids:iteration.step_output?.data?.map(({id})=>id)??[],
      summary:iteration.other_steps.find(({step_key})=>step_key==='summary')??null,
      status:iteration.status,
    }));
    const actual={first_state:firstState,second_state:secondState,recipe_runs:observations(originals),
      recipe_steps:active.definition.steps.map(({id,kind})=>({id,kind})),trigger:active.definition.trigger};
    record.actual=actual;
    save();
    for (const run of actual.recipe_runs) {
      assert.deepEqual(run.contact_ids,['contact-copper','contact-cedar']);
      assert.ok(run.provider_date);
    }
    if (originals.every((run)=>run.other_steps.some(({error})=>error?.code==='transform_error'))) {
      try {
        await reviewer.goto(base.origin+'/cockpit/runs/'+second.execution_id);
        const detail=reviewer.getByTestId('run-detail-body');
        await detail.waitFor();
        await screenshot('nurture-failed-run');
        actual.cockpit_run=redact(await detail.innerText()).slice(0,2000);
      } catch (error) {
        actual.cockpit_diagnostic=redact(error.name);
      }
      const control=await workflow(nurture,'response-shape-control',(step,definition)=>{
        bind(step);
        definition.steps[1].expression=definition.steps[1].expression.replace('due_contacts.body.data','due_contacts.data.data');
      });
      const controlFirst=await run(control,{},m);
      const controlFirstState=workflowState(control.workflow_id);
      const controlSecond=await run(control,{},m);
      actual.control={runs:observations([controlFirst,controlSecond]),first_state:controlFirstState,
        second_state:workflowState(control.workflow_id)};
      response(controlFirst);
      response(controlSecond);
      assert.deepEqual(actual.control.runs.map(({summary})=>summary?.output_preview?.due_count),[2,2]);
      assert.deepEqual([actual.control.first_state,actual.control.second_state],[{present:true,value:null},{present:true,value:null}]);
      actual.message_requests=traffic().filter(({pathname})=>pathname==='/messages');
      assert.deepEqual(actual.message_requests,[]);
      assert.deepEqual([firstState,secondState],[{present:true,value:null},{present:true,value:null}]);
      record.product_discrepancy='The bound shipped transform reads a nonexistent body wrapper. Two 200 responses for the same cohort result in failed executions and a persisted null watermark; fixing only the transform path makes both runs return due_count=2, with no send logic.';
      throw new Error('Reproduced the released nurture response-shape and watermark discrepancy');
    }
    response(first);
    response(second);
    assert.deepEqual([firstState.value,secondState.value],actual.recipe_runs.map(({provider_date})=>provider_date));
    return actual;
  });
} finally {
  report.finished_at=new Date().toISOString();
  save();
  await browser.close();
}
