import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {verifyAudit} from './verify-audit.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
})).data;
const key = boot.api_key;
const reviewer = (await api('/v1/identity/users',key,'POST',{
  email:'qa-reviewer@example.test',display_name:'QA Reviewer',role:'member',invite:{},
},201)).data;
await api('/v1/identity/invites/redeem',null,'POST',{token:reviewer.invite.plaintext_token});
const reviewerKey=(await api('/v1/identity/api-keys',key,'POST',{
  owner_kind:'user',owner_id:reviewer.id,name:'QA reviewer',expires_at:new Date(Date.now()+3600000).toISOString(),
},201)).data.plaintext_key;
const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});
const page = await browser.newPage({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
page.setDefaultTimeout(11000);
const test = id => page.getByTestId(id).filter({visible:true}).first();
const report = {release:process.env.QA_RELEASE_TAG, expected:'An active bounded approval shows Renew before expiry. Cancel leaves its identity and bounds intact. After genuine expiry a due run is held; Cockpit renewal and resume permit a new scheduled result. The production grant is unaffected.', reads:{}, gui:{}, stages:{}, status:'needs_review'};
class NoticeComplete extends Error {}
const save = () => writeFileSync('evidence/observations.json', JSON.stringify(report,null,2)+'\n');
const shot = name => page.screenshot({path:'evidence/'+name+'.png', animations:'disabled',mask:[page.getByText(/@example\.test/).filter({visible:true})]});
const call = async (path, status=200, method='GET', body) => (await api(path,key,method,body,status)).data;
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function poll(fn, match, seconds, name) {
  const deadline=Date.now()+seconds*1000;
  do {
    const rows=await fn();
    if(match(rows)) return rows;
    await delay(1600);
  } while(Date.now()<deadline);
  throw new Error('Timed out: '+name);
}
let schedule;
try {
  await page.goto(base.href);
  await test('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(reviewerKey);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=test('setup-skip');
  try {await skip.waitFor({timeout:3500}); await skip.click(); await skip.waitFor({state:'hidden'});}
  catch(error) {if(error.name!=='TimeoutError') throw error;}
  const csrf=await page.evaluate(async()=> (await (await fetch('/v1/cockpit/bootstrap')).json()).csrf_token);
  assert.ok(csrf,'authenticated Cockpit CSRF token');
  const workflow=await call('/v1/workflows',201,'POST',{name:'Synthetic stock reconciliation',slug:'synthetic-stock-reconciliation',
    output_schema:{type:'object',properties:{summary:{type:'string',contentMediaType:'text/markdown'}}},
    output_transform:'$scope.count.data',steps:[
    {kind:'transform',id:'count',language:'javascript',expression:'return {units:17,reference:"QA-STOCK",summary:"# QA-STOCK — 17 units"};'},
  ]});
  const path='/v1/workflows/'+workflow.id;
  const auth=path+'/execution-authorities';
  const browse=()=>page.goto(new URL('/cockpit/workflows/'+workflow.id+'#workflow-automation',base).href);
  async function grant(environment, milliseconds) {
    const preview=await call(path+'/versions/'+workflow.current_version_id+'/authority-preview?environment='+environment);
    const request={
      workflow_version_id:workflow.current_version_id,execution_environment:environment,expected_manifest_digest:preview.digest,
      valid_from:preview.suggested_bounds.valid_from,valid_until:new Date(Date.now()+milliseconds).toISOString(),max_runs:20,start_run:false,
    };
    const response=await page.evaluate(async ({auth,csrf,request})=>{
      const raw=await fetch(auth,{method:'POST',headers:{'x-subkit-csrf':csrf,'content-type':'application/json'},body:JSON.stringify(request)});
      const data=await raw.json();
      return {http:raw.status,id:data.id,code:data.code};
    },{auth,csrf,request});
    assert.equal(response.http,201,'grant setup '+environment+' '+(response.code ?? ''));
    return response.id;
  }
  const brief = row=>({id:row.id,version:row.workflow_version_id,environment:row.execution_environment,state:row.state,valid_until:row.valid_until,ready:row.ready_for_new_run});
  const authority = async id => brief(await call(auth+'/'+id));
  const prod=await grant('prod',864000000);
  const dev=await grant('dev',100000);
  schedule=await call('/v1/schedules',201,'POST',{workflow_id:workflow.id,cron:'* * * * *',timezone:'UTC',execution_mode:'dev',input:{}});
  report.reads.before={dev:await authority(dev),prod:await authority(prod)};
  const attention=async()=> (await call('/v1/attention')).items.filter(x=>x.subject?.id===workflow.id).map(x=>({id:x.id,reason:x.reason,action:x.actions?.[0]?.verb}));
  report.reads.attentionBefore=await poll(attention,rows=>rows.some(x=>x.reason==='approval_expiring'),12,'upcoming attention');
  await browse();
  const expiry=test('workflow-expiry-strip');
  await expiry.waitFor();
  report.gui.expiry=await expiry.innerText();
  await shot('upcoming-notice');
  const observedAt=await page.evaluate(()=>new Date().toISOString());
  const deadline=report.reads.before.dev.valid_until;
  const sameDay=deadline.slice(0,10)===observedAt.slice(0,10) && Date.parse(deadline)>Date.parse(observedAt);
  const noticeStatus=sameDay && /ends tomorrow/i.test(report.gui.expiry) ? 'failed'
    : sameDay && /ends today/i.test(report.gui.expiry) ? 'passed' : 'inconclusive';
  report.goals=[{id:'same-day-deadline-readback',status:noticeStatus,timezone:'UTC',observedAt,deadline,
    attention:report.reads.attentionBefore,notice:report.gui.expiry}];
  if(process.env.QA_EXPIRY_NOTICE_ONLY) {
    report.status=noticeStatus;
    if(noticeStatus!=='passed') process.exitCode=1;
    throw new NoticeComplete();
  }
  await test('workflow-expiry-strip-renew').click();
  const dialog=test('authority-grant-dialog');
  await dialog.waitFor();
  await shot('renew-review');
  await test('authority-grant-cancel').click();
  await dialog.waitFor({state:'hidden'});
  report.reads.afterCancel=await authority(dev);
  assert.deepEqual(report.reads.afterCancel,report.reads.before.dev);
  report.stages.noticeAndCancel='passed';
  save();

  const history = async ()=>(await call(path+'/schedule-occurrences')).items;
  const held = await poll(history,rows=>rows.some(x=>x.state==='held' && x.reason_code==='execution_authority_unavailable'),195,'held after real expiry');
  report.reads.held=held.find(x=>x.state==='held');
  assert.equal(report.reads.held.execution_id,null);
  assert.equal((await authority(dev)).state,'expired');
  assert.deepEqual(await authority(prod),report.reads.before.prod);
  report.stages.realHoldAndAlternateGrant='passed';
  save();
  const schedulePath='/v1/schedules/'+schedule.id;
  const scheduleRead=async()=> (await call('/v1/schedules?workflow_id='+workflow.id)).schedules.find(x=>x.id===schedule.id);
  await browse();
  await test('workflow-automation').waitFor();
  report.gui.held=await test('workflow-automation').innerText();
  await shot('held-before-renew');
  await call(schedulePath,200,'PUT',{paused:true});
  assert.equal((await scheduleRead()).paused,true);
  await browse();
  const approve=test('workflow-automation').getByRole('button',{name:/approve|review/i}).first();
  await approve.click();
  await dialog.waitFor();
  const devRadio=test('authority-environment-dev');
  if(await devRadio.isVisible()) await devRadio.click();
  const confirm=test('authority-grant-confirm');
  await confirm.waitFor();
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===auth),
    confirm.click(),
  ]);
  report.gui.renewHttp=response.status();
  assert.equal(response.status(),201);
  const renewed=(await response.json()).id;
  report.reads.renewed=await authority(renewed);
  assert.notEqual(renewed,dev);
  assert.equal(report.reads.renewed.version,report.reads.before.dev.version);
  assert.equal(report.reads.renewed.environment,'dev');
  assert.deepEqual(await authority(prod),report.reads.before.prod);
  assert.equal((await scheduleRead()).paused,true);
  await browse();
  const resume = test('workflow-automation').getByRole('button',{name:/resume/i}).first();
  const [resumed] = await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===schedulePath),
    resume.click(),
  ]);
  report.gui.resume={http:resumed.status(),paused:(await scheduleRead()).paused};
  assert.deepEqual(report.gui.resume,{http:200,paused:false});
  await shot('resumed');
  report.stages.cockpitRenewAndResume='passed';
  save();
  const rows=await poll(history,entries=>entries.some(x=>x.execution_id&&x.run_outcome==='succeeded'&&Date.parse(x.started_at)>Date.parse(report.reads.held.due_at)),145,'post-renewal scheduled success');
  const recovered=rows.find(x=>x.execution_id&&x.run_outcome==='succeeded'&&Date.parse(x.started_at)>Date.parse(report.reads.held.due_at));
  const run=await call('/v1/executions/'+recovered.execution_id);
  const steps=(await call('/v1/executions/'+recovered.execution_id+'/steps')).items;
  const artifact=run.result_markdown;
  report.reads.recovered={occurrence:recovered,authority:run.execution_authority_id,output:steps.find(x=>x.step_key==='count')?.output_preview,artifact};
  assert.equal(report.reads.recovered.authority,renewed);
  assert.deepEqual(report.reads.recovered.output,{units:17,reference:'QA-STOCK',summary:'# QA-STOCK — 17 units'});
  assert.equal(artifact,'# QA-STOCK — 17 units');
  const audit=async action=>(await call('/v1/audit-log?'+new URLSearchParams({action,limit:'50'}))).items;
  report.reads.audit={
    grant:(await audit('workflow.authority_granted')).filter(x=>x.resource_id===renewed).map(x=>({action:x.action,resource_id:x.resource_id,result:x.result})),
    resume:(await audit('schedule.updated')).filter(x=>x.resource_id===schedule.id).map(x=>({action:x.action,resource_id:x.resource_id,result:x.result,actor_type:x.actor_type,paused:x.metadata?.patch?.paused})),
  };
  verifyAudit(report);
  report.stages.scheduledResult='passed';
  report.status='passed';
} catch(error) {
  if (!(error instanceof NoticeComplete)) {
    report.diagnostic=String(error.message).split('\n').slice(0,9).join('\n').replace(/https?:\/\/[^\s]+/g,'[loopback]');
    await shot('interrupted').catch(()=>{});
    process.exitCode=1;
  }
} finally {
  if(schedule) report.reads.cleanupHttp=(await api('/v1/schedules/'+schedule.id,key,'PUT',{paused:true},null)).http;
  save();
  await browser.close();
}
