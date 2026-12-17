import {observeApproval} from '../lib/recipe-approval.mjs';
import {fixtureWorkflow, fixturePath} from '../lib/recipe-fixture.mjs';
import {recipeJson} from '../lib/recipe-cli.mjs';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');
import {db, otherDb, pageId, secondPageId, blockIds} from './receiver.mjs';

const base = new URL(process.env.QA_BASE);
const receiver = new URL(process.env.QA_RECEIVER);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(receiver.hostname, '127.0.0.1');
const releaseTag = process.env.QA_RELEASE_TAG;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const report = {release:releaseTag, started_at:new Date().toISOString(), provider:'simulated Notion legacy API 2022-06-28', cases:[], http:[]};
const originals = {};
const edited = {};
const save = () => {
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
  writeFileSync('evidence/recipes.json',JSON.stringify({originals,edited},null,2)+'\n');
};
let key;
const secrets = [process.env.QA_NOTION_TOKEN, readFileSync('bootstrap-token','utf8')];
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
    caseRecord.actual=await fn(caseRecord.measurements);
    caseRecord.shipped_provider_outcome=caseRecord.measurements.filter((row)=>row.variant==='shipped').map((row)=>({
      recipe:row.recipe,outcome:row.execution_outcome?.kind,provider_status:row.requests.map((request)=>request.status),
    }));
    caseRecord.status=caseRecord.shipped_provider_outcome.some((row)=>row.outcome!=='succeeded')
      ? 'passed_with_explicit_configuration' : 'passed';
  } catch (error) {
    caseRecord.diagnostic=redact(error.stack).replaceAll(base.origin,'[engine]').slice(0,1400);
    caseRecord.status='needs_review';
    process.exitCode=1;
  } finally {
    save();
    console.log(id,caseRecord.status);
  }
}
function traffic() {
  return readFileSync('evidence/notion-http.jsonl','utf8').trim().split('\n').map(JSON.parse);
}
async function provider(method,path,body) {
  const res=await fetch(receiver.origin+'/v1'+path,{
    method,headers:{'content-type':'application/json',authorization:'Bearer '+process.env.QA_NOTION_TOKEN,
    'notion-version':'2022-06-28','x-qa-readback':'yes'},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  assert.equal(res.status,200);
  return res.json();
}
const boot=await api('POST','/v1/bootstrap/complete',{
  token:secrets[1],admin_email:'owner@example.test',tenant_name:'Synthetic Cedar Notion',llm_provider:'mock',llm_api_key:'mock',
});
secrets.push(boot.api_key);
const fixture=await api('POST','/v1/identity/users',{email:'editor@example.test',display_name:'Synthetic Knowledge Editor',role:'member',invite:{}},201,boot.api_key);
const member=await api('POST','/v1/identity/invites/redeem',{token:fixture.invite.plaintext_token});
key=member.api_key;
secrets.push(key);
await api('GET','/v1/identity/whoami');
const connector=await api('POST','/v1/connectors/from-template/notion',{environment:'dev',ingest_now:false},201,boot.api_key);
await api('PATCH','/v1/connectors/'+connector.id,{base_url:receiver.href},200,boot.api_key);
await api('POST','/v1/connectors/'+connector.id+'/credentials',{mode:'bearer',token:secrets[0]},201,boot.api_key);
const savedConnector=await api('GET','/v1/connectors/'+connector.id,undefined,200,boot.api_key);
assert.equal(savedConnector.slug,'notion');
report.connector={slug:savedConnector.slug,template_slug:savedConnector.template_slug,environment:savedConnector.environment,
  static_headers:savedConnector.config?.static_headers??null,probe_headers:savedConnector.config?.probe_endpoint?.headers??null};
assert.equal(savedConnector.base_url,receiver.href);

const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
async function login(credential) {
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  page.setDefaultTimeout(7000);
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
  const recipe=await api('GET','/v1/connector-templates/notion/recipes/'+slug);
  originals[slug]=recipe;
  const definition=fixtureWorkflow(recipe,savedConnector);
  if (edit) {
    bind(definition.steps[0]);
    edit(definition.steps[0],definition);
  }
  const identity='qa-notion-'+slug+'-'+variant;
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
  const button = reviewer.getByTestId(edit?'authority-grant-confirm':'authority-activate-only');
  await observeApproval(reviewer,preview,Boolean(edit),'button',()=>button.filter({visible:true}).first().waitFor());
  const endpoint=edit?'/execution-authorities':'/activate-draft';
  const visibleText=await sheet.innerText();
  if (['search','create-page'].includes(slug)) await screenshot(slug+'-'+variant+'-approval');
  const [approval]=await Promise.all([
    observeApproval(reviewer,preview,Boolean(edit),'response',()=>reviewer.waitForResponse((r)=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+endpoint)),
    observeApproval(reviewer,preview,Boolean(edit),'click',()=>button.filter({visible:true}).first().click()),
  ]);
  const payload=await approval.json();
  report.http.push({surface:'cockpit',slug,variant,path:path+endpoint,method:'POST',status:approval.status(),code:payload.code??null});
  report.approvals??=[];
  report.approvals.push({slug,variant,mode:edit?'grant':'apply-only',dialog:visibleText.slice(0,1500)});
  assert.ok(approval.ok(),JSON.stringify(payload).slice(0,500));
  assert.equal((await api('GET',path)).current_version_id,draft.version_id);
  return {...draft,definition,authority:edit?payload.id:null,slug,variant};
}
async function run(workflow,input,measurements) {
  const offset=traffic().length;
  const grantedWrite = workflow.authority && workflow.definition.steps[0].method !== 'GET' &&
    workflow.definition.steps[0].side_effects !== 'read';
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
  const actual={recipe:workflow.slug,variant:workflow.variant,invocation:grantedWrite?'http-with-authority':'cli',
    cli_exit:exit,cli_stderr:stderr,cli_status:cliRead.value.status,cli_steps:value.steps,execution_outcome:row.outcome,execution_id:row.id,version:row.workflow_version_id,status:row.status,step_status:step?.status,
    step_output:step?.output_preview??value.steps?.[0]?.output??value.output,error:step?.error?.code??null,message:step?.error?.message??null,requests};
  measurements.push(actual);
  assert.equal(row.workflow_version_id,workflow.version_id);
  assert.deepEqual(row.input,input);
  return actual;
}
function bind(step) {
  const path=fixturePath(step,savedConnector);
  step.path=path;
  delete step.url;
  step.connector_id=connector.id;
  const variables=Object.fromEntries([...step.path.matchAll(/\$\{(input\.[a-z_]+)\}/g)]
    .map(([,name])=>[name,{class:'uuid'}]));
  step.boundary={variables,max_body_bytes:step.body?4096:0,max_calls:step.pagination?3:1};
  if (step.pagination) step.pagination.max_pages=3;
  if (step.method==='POST' && (step.path==='/search'||step.path.endsWith('/query'))) step.side_effects='read';
}
const versioned=(step) => {step.headers={...step.headers,'Notion-Version':'2022-06-28'};};
function response(actual) {
  assert.equal(actual.status,'succeeded',JSON.stringify(actual).slice(0,700));
  return actual.step_output?.body??actual.step_output?.data??actual.step_output;
}
async function shippedThenVersioned(slug,input,measurements) {
  const baseline=await run(await workflow(slug,'shipped'),input,measurements);
  if (baseline.requests.length===0 || baseline.requests.some((req)=>['missing_version','unauthorized'].includes(req.code))) {
    const bound=await run(await workflow(slug,'bound',()=>{}),input,measurements);
    if (bound.requests.some((req)=>req.code==='missing_version')) {
      return run(await workflow(slug,'explicit-version',versioned),input,measurements);
    }
    return bound;
  }
  return baseline;
}
try {
  await provider('GET','/users/me');
  save();
  await goal('locate-exact-database','Search similar titles; an exact title and database object pick Cedar Register rather than its archive.',async (m)=>{
    const actual=await shippedThenVersioned('search',{q:'Cedar Register'},m);
    const order=response(actual).results;
    const exact=order.find((entry)=>entry.object==='database'&&entry.title[0].plain_text==='Cedar Register');
    assert.equal(exact.id,db);
    assert.deepEqual(order.map((entry)=>entry.id),[otherDb,db]);
    const direct=await provider('POST','/search',{query:'Cedar Register',page_size:50});
    assert.deepEqual(order,direct.results);
    return {exact:exact.id,candidates:order.map((entry)=>entry.id)};
  });
  const filter={property:'Stage',select:{equals:'Ready'}};
  await goal('query-ready-editorial-rows','The shipped Query recipe is compared with an explicit Stage filter, which returns only the Ready row and preserves its reference.',async (m)=>{
    const baseline=await shippedThenVersioned('query-database',{database_id:db},m);
    assert.deepEqual(response(baseline).results.map((row)=>row.id),[pageId,secondPageId]);
    const actual=await run(await workflow('query-database','with-stage-filter',(step)=>{
      versioned(step);
      step.body={...step.body,filter};
    }),{database_id:db},m);
    const direct=await provider('POST','/databases/'+db+'/query',{filter,page_size:100});
    assert.deepEqual(response(actual).results,direct.results);
    assert.deepEqual(direct.results.map((row)=>row.id),[pageId]);
    assert.equal(direct.results[0].properties.Reference.rich_text[0].plain_text,'CEDAR-42');
    return {baseline_ids:[pageId,secondPageId],filtered_ids:[pageId],reference:'CEDAR-42'};
  });
  await goal('create-and-reopen-page','A new database page is persisted once with the expected title and ID, then reopened by a separate Get page execution and direct provider read.',async (m)=>{
    const actual=await shippedThenVersioned('create-page',{database_id:db,title:'Cedar handoff record'},m);
    const created=response(actual);
    const read=await shippedThenVersioned('get-page',{page_id:created.id},m);
    assert.deepEqual(response(read),await provider('GET','/pages/'+created.id));
    assert.equal(created.parent.database_id,db);
    assert.equal(created.properties.Name.title[0].plain_text,'Cedar handoff record');
    assert.equal(m.flatMap((run)=>run.requests).filter((req)=>req.method==='POST'&&req.status===200).length,1);
    return {page_id:created.id,title:created.properties.Name.title[0].plain_text};
  });
  await goal('reject-edit-and-recover-with-sibling-preserved','A rejected Stage edit leaves the page intact. A corrected PATCH changes Stage only and leaves the sibling Reference untouched.',async (m)=>{
    const before=await provider('GET','/pages/'+pageId);
    const invalid={page_id:pageId,properties:{Stage:{select:{name:'Invalid'}}}};
    const rejected=await shippedThenVersioned('update-page',invalid,m);
    assert.equal(rejected.status,'failed');
    assert.ok(rejected.requests.some((req)=>req.status===400&&req.code==='validation_error'));
    assert.deepEqual(await provider('GET','/pages/'+pageId),before);
    const succeeded=await run(await workflow('update-page','corrected',versioned),{page_id:pageId,properties:{Stage:{select:{name:'Draft'}}}},m);
    const after=await provider('GET','/pages/'+pageId);
    assert.deepEqual(response(succeeded),after);
    assert.notEqual(succeeded.execution_id,rejected.execution_id);
    assert.equal(after.properties.Stage.select.name,'Draft');
    assert.deepEqual(after.properties.Reference,before.properties.Reference);
    return {rejected_run:rejected.execution_id,corrected_run:succeeded.execution_id,stage:after.properties.Stage.select.name,reference:after.properties.Reference.rich_text[0].plain_text};
  });
  await goal('reopen-children-in-provider-order','A single saved recipe follows the provider cursor and returns all three immediate children in receiver order.',async (m)=>{
    const actual=await shippedThenVersioned('list-page-children',{page_id:pageId},m);
    const first=await provider('GET','/blocks/'+pageId+'/children?page_size=100');
    const second=await provider('GET','/blocks/'+pageId+'/children?page_size=100&start_cursor='+first.next_cursor);
    assert.deepEqual([...first.results,...second.results].map((row)=>row.id),blockIds);
    const output=response(actual);
    const blocks=Array.isArray(output)?output:output.results;
    assert.deepEqual(blocks?.map((row)=>row.id),blockIds);
    assert.deepEqual(actual.requests.map((request)=>request.query.start_cursor??null),[null,first.next_cursor]);
    return {block_ids:blockIds,labels:blocks.map((row)=>row[row.type].rich_text[0].plain_text)};
  });
  await reviewer.goto(base.origin+'/cockpit/workflows');
  await reviewer.getByText(/notion-search shipped/).filter({visible:true}).first().waitFor();
  await screenshot('published-recipe-workflows');
} catch(error) {
  report.harness_diagnostic=redact(error.stack).slice(0,1300);
  process.exitCode=1;
} finally {
  report.finished_at=new Date().toISOString();
  save();
  await browser.close();
}
