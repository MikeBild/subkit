import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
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

async function api(path, expected, { key = admin, body } = {}) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  appendFileSync(evidence + '/http.jsonl', JSON.stringify({at: new Date().toISOString(), method: body ? 'POST' : 'GET',
    path: path.replaceAll(/[a-f0-9-]{36}/g, ':id'), status: response.status, code: result.code}) + '\n');
  assert.equal(response.status, expected, path + ' ' + (result.code ?? ''));
  return result;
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

const exec = promisify(execFile);
let author, operatorKey;
const record = (event, data) => appendFileSync(evidence+'/transitions.jsonl',
  JSON.stringify({event, at:new Date().toISOString(), ...data})+'\n');
async function cli(...args) {
  const start = performance.now();
  let result;
  try {
    result = await exec(process.env.QA_HISTORY_CLI,args,{env:{PATH:process.env.PATH, HOME:process.cwd()+'/home',
      SUBKIT_ENGINE_URL:base, SUBKIT_API_KEY:operatorKey, NO_COLOR:'1', NO_UPDATE_CHECK:'1'},timeout:25000});
  } catch (error) {
    record('cli-refusal',{arguments:args, exit:error.code, stdout:error.stdout, stderr:error.stderr});
    throw error;
  }
  record('cli',{arguments:args,exit:0,wallMs:Math.round(performance.now()-start),...result});
  return result.stdout;
}
async function create(name, steps) {
  const definition = {name, slug:name.toLowerCase().replaceAll(' ','-'),
    input_schema:{type:'object',required:['job'],properties:{job:{type:'string'}}},
    steps,output_transform:'$scope.report.data'};
  const {workflow_id:id,version_id:version} = await api('/v1/workflows/drafts',201,{key:operatorKey,body:{definition}});
  const path='/v1/workflows/'+id;
  const preview=await api(path+'/versions/'+version+'/authority-preview?environment=dev',200,{key:operatorKey});
  const approved=await author.evaluate(async ({path,version,digest})=>{
    const session=await (await fetch('/v1/cockpit/bootstrap')).json();
    const response=await fetch(path+'/activate-draft',{method:'POST',
      headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
      body:JSON.stringify({workflow_version_id:version,expected_current_version_id:null,
        execution_environment:'dev',expected_manifest_digest:digest})});
    return response.status;
  },{path,version,digest:preview.digest});
  record('published',{name,id,version,approved});
  assert.equal(approved,200);
  assert.equal((await api(path,200,{key:operatorKey})).current_version_id,version);
  return {id,version,name};
}
const root='/v1/executions';
const detail = id => api(root+'/'+id,200,{key:operatorKey});
const run = (fixture,job,queued=false) => api(root,queued?202:200,{key:operatorKey,body:{
  source:'saved',workflow_id:fixture.id,input:{job},async:queued,idempotency_key:marker+job,
}});
const project = row => ({id:row.id,workflow:row.workflow_id,version:row.workflow_version_id,
  parent:row.parent_execution_id,input:row.input,status:row.status,report:row.result_markdown,
  cause:row.outcome?.cause_class,started:row.started_at,finished:row.finished_at,
  durationMs:row.started_at&&row.finished_at ? Date.parse(row.finished_at)-Date.parse(row.started_at) : null});
async function poll(read, ready, timeout=22000) {
  const end=Date.now()+timeout;
  do {
    const result=await read();
    if (ready(result)) return result;
    await delay(200);
  } while(Date.now()<end);
  throw new Error('Expected state did not settle in '+timeout+' ms');
}
const screenshot = (page,name) => page.screenshot({path:evidence+'/'+name+'.png',animations:'disabled'});
async function goal(id,expected,work) {
  const item={id,expected,status:'inconclusive'};
  report.goals.push(item);
  try {
    const {pass,...actual}=await work();
    item.actual=actual;
    item.status=pass?'passed':'failed';
  } catch (error) {
    item.error=error.message.split('\n')[0];
  }
  if (item.status!=='passed') process.exitCode=1;
  save();
}

try {
  const boot=await api('/v1/bootstrap/complete',200,{key:null,body:{token,
    admin_email:'dispatch-operator@example.test',tenant_name:'Synthetic dispatch operations',
    llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  operatorKey=await keyFor(boot.user_id,'Dispatch operator');
  browser=await chromium.launch({executablePath:'/usr/bin/chromium'});
  author=await signIn(operatorKey);
  await goal('operator-correct-job-from-recent-runs','Find the failing manual dispatch job in Cockpit recent Runs and restart the same approved version with a corrected job reference, preserving the failed original.',async ()=>{
    const fixture=await create('Dispatch job resolver',[{id:'report',kind:'transform',language:'javascript',
      expression:'const job=input.input.job; if(job!=="DOCK-42") throw new Error("Unknown dispatch job: "+job+"; verify the job reference."); return {result_markdown:"# Dispatch receipt\\n\\nResolved job "+job+"."};'}]);
    const failed=await run(fixture,'DOCK-24');
    const original=project(await detail(failed.execution_id));
    record('original',original);
    assert.equal(original.status,'failed');
    const attention=await api('/v1/attention',200,{key:operatorKey});
    const inAttention=attention.items.some(item=>item.id==='workflow:'+fixture.id);
    record('attention-scope',{manualRunListed:inAttention});
    await author.getByTestId('nav-workflows').click();
    await author.getByText('Dispatch job resolver',{exact:true}).first().click();
    const row=author.getByTestId('workflow-detail').getByRole('list',{name:'Recent runs'}).getByRole('listitem')
      .filter({hasText:'Failed'}).getByRole('button').first();
    await row.waitFor();
    await screenshot(author,'recent-failed-run');
    await row.click();
    await author.waitForURL(url=>url.pathname.endsWith('/runs/'+original.id));
    await author.getByTestId('run-detail-result').waitFor();
    await screenshot(author,'failed-original');
    const rerun=JSON.parse(await cli('executions','rerun',original.id,'--input',JSON.stringify({job:'DOCK-42'})));
    const recovered=project(await detail(rerun.execution_id));
    const readOriginal=project(await detail(original.id));
    const lineage=await api(root+'?parent_execution_id='+original.id,200,{key:operatorKey});
    const childListed=lineage.items.length===1 && lineage.items[0].id===recovered.id;
    const cliHistory=JSON.parse(await cli('executions','list','--parent',original.id,'--json'));
    const cliRows=Array.isArray(cliHistory)?cliHistory:cliHistory.items;
    const childListedCli=cliRows.length===1 && cliRows[0].id===recovered.id;
    await author.goto(base+'/cockpit/runs/'+recovered.id);
    await author.getByTestId('run-detail-result').getByText('Resolved job DOCK-42.').first().waitFor();
    await screenshot(author,'corrected-result');
    const unchanged=JSON.stringify(original)===JSON.stringify(readOriginal);
    const pass=recovered.status==='succeeded'&&
      recovered.version===fixture.version&&recovered.parent===original.id&&recovered.input.job==='DOCK-42'&&
      recovered.report?.includes('Resolved job DOCK-42.')&&childListed&&childListedCli&&unchanged;
    return {pass,manualRunListedInAttention:inAttention,original,recovered,childListed,childListedCli,unchanged};
  });
  await goal('operator-abort-waiting-job-before-report','Abort a waiting dispatch job before it publishes any report, while a separate waiting job completes on the same version.',async ()=>{
    const duration=9000;
    const fixture=await create('Delayed dispatch handoff',[
      {id:'wait',kind:'wait',duration_ms:duration},
      {id:'report',kind:'transform',language:'javascript',depends_on:['wait'],
       expression:'return {result_markdown:"# Delayed dispatch\\n\\nCompleted "+input.input.job+"."};'}]);
    const began=performance.now();
    const stopped=await run(fixture,'CANCEL-51',true);
    const control=await run(fixture,'KEEP-52',true);
    const cancelledId=stopped.execution_id;
    const live=await poll(()=>detail(cancelledId), row=>row.status==='running');
    record('target-live',project(live));
    await cli('executions','abort',cancelledId);
    const terminal=await poll(()=>detail(cancelledId),row=>['aborted','cancelled','failed','succeeded'].includes(row.status));
    const elapsed=Math.round(performance.now()-began);
    const completed=await poll(()=>detail(control.execution_id),row=>row.status==='succeeded');
    const final=project(await detail(cancelledId));
    const other=project(completed);
    const stepList=(await api(root+'/'+cancelledId+'/steps',200,{key:operatorKey})).items;
    record('cancelled-steps',{steps:stepList.map(step=>({key:step.step_key,status:step.status,durationMs:step.duration_ms}))});
    const reportStepExecuted=stepList.some(step=>step.step_key==='report'&&step.status==='succeeded');
    await author.goto(base+'/cockpit/runs/'+cancelledId);
    const result=author.getByTestId('run-detail-result');
    await result.waitFor();
    const noReport=(await result.innerText()).includes('This run left no result.');
    await screenshot(author,'cancelled-job');
    const pass=terminal.status==='aborted'&&final.status==='aborted'&&final.report===null&&noReport&&
      !reportStepExecuted&&other.status==='succeeded'&&other.report?.includes('Completed KEEP-52.')&&
      other.version===final.version&&other.id!==final.id;
    return {pass,terminalObservedMs:elapsed,waitMs:duration,cancelled:final,control:other,reportStepExecuted,noReport};
  });
} catch(error) {
  report.blocker=error.message.split('\n')[0];
  process.exitCode=1;
} finally {
  await browser?.close();
  save();
}
