import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const playwright = await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');
const chromium = playwright.chromium ?? playwright.default?.chromium;
assert.ok(chromium, 'Playwright module must export Chromium');

const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence } = process.env;
const token = readFileSync('bootstrap-token', 'utf8');
assert.equal(new URL(base).hostname, '127.0.0.1');
const marker = randomUUID().slice(0, 8);
const releaseTag = JSON.parse(readFileSync(evidence + '/release.json')).tag;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const report = { release: releaseTag, marker, goals: [] };
let admin, browser;
const save = () => writeFileSync(evidence + '/observations.json', JSON.stringify(report, null, 2) + '\n');

async function api(path, expected, { key = admin, body, method = body ? 'POST' : 'GET', environment } = {}) {
  const response = await fetch(base + path, { method, redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }), ...(environment && {'x-subkit-environment':environment}) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  appendFileSync(evidence + '/http.jsonl', JSON.stringify({at: new Date().toISOString(), method,
    path: path.replaceAll(/[a-f0-9-]{36}/g, ':id'), status: response.status, code: result.code}) + '\n');
  if (expected !== null) assert.equal(response.status, expected, path + ' ' + (result.code ?? ''));
  return expected === null ? {status: response.status, result} : result;
}
async function keyFor(id, name) {
  return (await api('/v1/identity/api-keys', 201, { body: {
    owner_kind: 'user', owner_id: id, name, expires_at: new Date(Date.now() + 1800000).toISOString(),
  }})).plaintext_key;
}
async function signIn(key) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
  return page;
}

const call = promisify(execFile);
const event = {level:'warning',title:'Staging lane occupied',detail:'Synthetic dock 7'};
const severe = {...event,level:'error'};
const writes = [];
const record = (kind, payload) => appendFileSync(evidence+'/runtime.jsonl',
  JSON.stringify({at:new Date().toISOString(),kind,...payload})+'\n');
const receiver = createServer(async (req,res) => {
  const chunks=[];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  if (req.method!=='POST'||req.url!=='/api/chat.postMessage'||raw.length>4096) {
    res.writeHead(404).end(); return;
  }
  const data=JSON.parse(raw);
  const ts='1790755200.'+String(writes.length+1).padStart(6,'0');
  writes.push({channel:data.channel,text:data.text,ts});
  record('loopback-write',writes.at(-1));
  res.writeHead(200,{'content-type':'application/json',connection:'close'}).end(JSON.stringify({ok:true,ts}));
});
await new Promise(resolve => receiver.listen(0,'127.0.0.1',resolve));
let authorKey, page, connector;
async function cli(...args) {
  const began=performance.now();
  let result;
  try { result=await call(process.env.QA_HISTORY_CLI,args,{timeout:45000,env:{PATH:process.env.PATH,
    HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:authorKey,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}}); }
  catch(error) {
    record('cli-error',{args,exit:error.code,stdout:error.stdout,stderr:error.stderr});
    throw error;
  }
  record('cli',{args,ms:Math.round(performance.now()-began),...result});
  return result.stdout;
}
async function approve(path, version, current) {
  const preview = await api(path+'/versions/'+version+'/authority-preview?environment=dev',200,{key:authorKey});
  const response=await page.evaluate(async ({path,version,current,digest})=>{
    const session=await (await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path+'/activate-draft',{method:'POST',
      headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
      body:JSON.stringify({workflow_version_id:version,expected_current_version_id:current,
        execution_environment:'dev',expected_manifest_digest:digest})});
    return {status:res.status,data:await res.json()};
  },{path,version,current,digest:preview.digest});
  record('approval',{version,status:response.status,code:response.data.code,
    requestRefusals:preview.request_refusals});
  return response;
}
async function grant(path, version) {
  const preview=await api(path+'/versions/'+version+'/authority-preview?environment=dev',200,{key:authorKey});
  const response=await page.evaluate(async ({path,data})=>{
    const {csrf_token}=await (await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path+'/execution-authorities',{method:'POST',
      headers:{'content-type':'application/json','x-subkit-csrf':csrf_token},body:JSON.stringify(data)});
    return {status:res.status,body:await res.json()};
  },{path,data:{workflow_version_id:version,execution_environment:'dev',expected_manifest_digest:preview.digest,
    valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:8}});
  record('run-authority',{version,status:response.status,code:response.body.code,refusals:preview.request_refusals});
  assert.equal(response.status,201,response.body.code);
  return response.body.id;
}
async function execute(id,version,input,authority) {
  const result=await api('/v1/executions',200,{key:authorKey,environment:'dev',
    body:{source:'saved',workflow_id:id,input,execution_authority_id:authority,hold_writes:false}});
  const stored=await api('/v1/executions/'+result.execution_id,200,{key:authorKey});
  record('execution',{id:result.execution_id,version:stored.workflow_version_id,status:stored.status,
    holdWrites:result.hold_writes,output:result.output,error:result.error,
    steps:result.steps?.map(step=>({key:step.step_key,status:step.status,code:step.error?.code}))});
  assert.equal(stored.workflow_version_id,version);
  assert.equal(stored.status,'succeeded');
  return result.output;
}
function goal(id,expected,actual,pass) {
  report.goals.push({id,expected,actual,status:pass?'passed':'failed'});
  if(!pass) process.exitCode=1;
  save();
}
const shot = name => page.screenshot({path:evidence+'/'+name+'.png',animations:'disabled'});
const recipeSlug='webhook-to-slack';
try {
  const boot=await api('/v1/bootstrap/complete',200,{key:null,body:{token,
    admin_email:'solution-operator@example.test',tenant_name:'Synthetic dispatch solutions',
    llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  authorKey=await keyFor(boot.user_id,'Synthetic solution operator');
  await api('/v1/settings/egress.mode',200,{key:authorKey,method:'PUT',body:{value:'permissive'}});
  const pack=await api('/v1/recipe-packs/solutions',200,{key:authorKey});
  const recipe=pack.recipes.find(row=>row.recipe_slug===recipeSlug);
  assert.ok(recipe?.workflow?.steps?.length);
  connector=await api('/v1/connectors',201,{key:authorKey,body:{
    name:'Synthetic Slack receiver',slug:'synthetic-slack',environment:'dev',driver:'http',
    auth_type:'none',base_url:'http://127.0.0.1:'+receiver.address().port+'/api',
    template_slug:'slack',template_source:'builtin'}});
  const installed=JSON.parse(await cli('workflows','create','--from-recipe',recipeSlug,
    '--bind','slack='+connector.id,'--input',JSON.stringify(severe),'--json'));
  const path='/v1/workflows/'+installed.id;
  const deployed=await api(path,200,{key:authorKey});
  record('installed',{id:installed.id,version:deployed.current_version_id,writeCount:writes.length});
  assert.equal(writes.length,0);
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  page=await signIn(authorKey);
  await page.goto(base+'/cockpit/workflows/'+installed.id);
  await page.getByText(recipeSlug,{exact:true}).first().waitFor({timeout:10000});
  await shot('installed');
  function definition(channel,threshold) {
    const workflow=structuredClone(recipe.workflow);
    workflow.slug=recipeSlug;
    for(const step of workflow.steps) {
      if(step.id==='settings') step.expression='return '+JSON.stringify({channel,min_level:threshold})+';';
      if(step.id==='post_message') {
        step.connector_id=connector.id;
        step.boundary={variables:{},max_body_bytes:4096,max_calls:1};
      }
    }
    return workflow;
  }
  async function stage(current,channel,threshold,input,phase) {
    const edited=definition(channel,threshold);
    const file='solution-'+phase+'.json';
    writeFileSync(file,JSON.stringify(edited));
    const before=writes.length;
    const preview=JSON.parse(await cli('workflows','preview',file,'--input',JSON.stringify(input),'--environment','dev'));
    const draft=await api(path+'/draft',200,{key:authorKey,method:'PUT',body:{
      expected_draft_version_id:null,expected_current_version_id:current,definition:edited}});
    assert.equal((await api(path,200,{key:authorKey})).current_version_id,current);
    const pending=await api(path+'/draft',200,{key:authorKey});
    assert.equal(pending.version_id,draft.version_id);
    const noWrites=writes.length===before;
    record('staged',{phase,previewStatus:preview.status,holdWrites:preview.hold_writes,noWrites,version:draft.version_id});
    assert.equal(preview.status,'succeeded');
    assert.ok(noWrites);
    const result=await approve(path,draft.version_id,current);
    assert.equal(result.status,200,result.data.code);
    return draft.version_id;
  }
  const v1=await stage(deployed.current_version_id,'#dispatch','error',severe,'baseline');
  const g1=await grant(path,v1);
  const low=await execute(installed.id,v1,event,g1);
  const high=await execute(installed.id,v1,severe,g1);
  const baselineWrites=writes.slice();
  goal('solution-route-only-important-event','A staged local Slack binding sends no preview writes and the reviewed installed workflow forwards only severe events.',
    {low,high,receiver:baselineWrites},writes.length===1&&low?.posted===false&&high?.posted===true&&
      writes[0]?.channel==='#dispatch'&&writes[0]?.text?.includes(event.title)&&high.slack_ts===writes[0]?.ts);
  const v2=await stage(v1,'#triage','warning',event,'update');
  const updated=await execute(installed.id,v2,event,await grant(path,v2));
  await page.goto(base+'/cockpit/workflows/'+installed.id);
  await page.getByText(recipeSlug,{exact:true}).first().waitFor({timeout:10000});
  await shot('reviewed-update');
  const history=JSON.parse(await cli('workflows','history',installed.id,'--json'));
  const restoreSource=history.find(row=>row.id===v1||row.version_id===v1);
  assert.ok(restoreSource);
  const restored=JSON.parse(await cli('workflows','restore',installed.id,String(restoreSource.version)));
  const restoreVersion=restored.current_version_id;
  const final=await execute(installed.id,restoreVersion,severe,await grant(path,restoreVersion));
  goal('solution-switch-routing-and-recover-previous-policy','Review an updated routing threshold and destination, then restore the previous approved routing behavior.',
    {v1,v2,restoreVersion,updated,final,receiver:writes.slice()},updated?.posted===true&&final?.posted===true&&
      writes.map(row=>row.channel).join(',')==='#dispatch,#triage,#dispatch'&&updated.slack_ts===writes[1]?.ts&&final.slack_ts===writes[2]?.ts);
  const keep=await api('/v1/workflows/drafts',201,{key:authorKey,body:{definition:{
    name:'Unrelated dispatch reference',slug:'unrelated-dispatch-reference',steps:[
      {id:'note',kind:'transform',language:'javascript',expression:'return 42;'}]}}});
  await cli('workflows','delete',installed.id);
  const absent=await api(path,null,{key:authorKey});
  const retained=await api('/v1/workflows/'+keep.workflow_id+'/draft',200,{key:authorKey});
  const retainedConnector=await api('/v1/connectors/'+connector.id,200,{key:authorKey});
  goal('solution-remove-workflow-preserving-unrelated-resources','Remove the installed workflow while preserving the separately configured connector and unrelated draft.',
    {removedStatus:absent.status,unrelatedVersion:retained.version_id,connectorRetained:retainedConnector.id===connector.id},
    absent.status===404&&retained.version_id===keep.version_id&&retainedConnector.id===connector.id);
} catch(error) {
  report.blocker=error.message.split('\n')[0];
  process.exitCode=1;
  await page?.screenshot({path:evidence+'/interrupted.png'}).catch(()=>{});
} finally {
  await browser?.close();
  await new Promise(resolve=>receiver.close(resolve));
  save();
}
