import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import { PIN } from '../release-pin.mjs';

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report = {status:'incomplete', observations:[], comparisons:[]};
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
function record(event,data={}) {
  report.observations.push({at:new Date().toISOString(),event,...data});
  writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
  console.log(event);
}
async function http(path,key=null,method='GET',body,expected=200) {
  const res=await fetch(new URL(path,base),{method,headers:{
    'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{}),
  },body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const value=await res.json().catch(()=>null);
  assert.equal(res.status,expected,method+' '+path+' HTTP '+res.status+' '+(value?.code??''));
  return value;
}
async function approve(path, version, preview, key, activate) {
  const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  try {
    const page=await browser.newPage();
    await page.goto(base.href);
    await page.getByTestId('auth-provider-api-key').click();
    const input=page.locator('input[name=api_key]').filter({visible:true}).first();
    await input.fill(key);
    await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
    await input.waitFor({state:'hidden'});
    const bounds=preview.suggested_bounds;
    return await page.evaluate(async ({path,payload})=>{
      const session=await (await fetch('/v1/cockpit/bootstrap')).json();
      const result=await fetch(path+'/execution-authorities',{method:'POST',headers:{
        'content-type':'application/json','x-subkit-csrf':session.csrf_token,
      },body:JSON.stringify(payload)});
      const body=await result.json();
      return {http:result.status,id:body.id,code:body.code};
    },{path,payload:{workflow_version_id:version,execution_environment:'dev',
      expected_manifest_digest:preview.digest,valid_from:bounds.valid_from,
      valid_until:new Date(Math.min(Date.parse(bounds.valid_until),Date.now()+20*60000)).toISOString(),
      max_runs:10,start_run:false,...(activate?{activation:{expected_current_version_id:null}}:{})}});
  } finally {await browser.close();}
}
let key, schedulePath, workflowPath;
try {
  const boot=await http('/v1/bootstrap/complete',null,'POST',{
    token:readFileSync('bootstrap-token','utf8'),admin_email:'qa-monitor@example.test',
    tenant_name:'Synthetic monitoring QA',llm_provider:'mock',llm_api_key:'mock',
  });
  key=(await http('/v1/identity/api-keys',boot.api_key,'POST',{
    owner_kind:'user',owner_id:boot.user_id,name:'Monitor operator',
    expires_at:new Date(Date.now()+3600000).toISOString(),
  },201)).plaintext_key;
  const spec=await http('/openapi.json');
  report.surface={version:spec.info.version,monitorResourcePaths:Object.keys(spec.paths).filter(path=>/\/monitors?(?:\/|$)/.test(path))};
  assert.equal(report.surface.version,PIN.version);
  const created=await http('/v1/workflows',key,'POST',{
    name:'Synthetic stock observations',slug:'synthetic-stock-observations',
    input_schema:{type:'object',properties:{units:{type:'integer'},unavailable:{type:'boolean'}},required:['units']},
    steps:[{id:'stock',kind:'transform',expression:"if (input.input.unavailable) throw new Error('Synthetic stock observation unavailable'); return { units: input.input.units };"}],
  },201);
  workflowPath='/v1/workflows/'+created.id;
  const workflow=await http(workflowPath,key);
  const version=workflow.current_version_id??workflow.draft_version_id??created.version_id;
  assert.ok(version);
  const approval=await approve(workflowPath,version,
    await http(workflowPath+'/versions/'+version+'/authority-preview?environment=dev',key),key,!workflow.current_version_id);
  record('exact_version_approval',{...approval,version,environment:'dev',maxRuns:10});
  assert.equal(approval.http,201);
  const inventory=()=>http('/v1/schedules?workflow_id='+created.id,key);
  const runs=async()=> (await http('/v1/executions?workflow_id='+created.id+'&limit=50',key)).items;
  const inbox=since=>http('/v1/notifications/inbox?since='+since,key);
  const initialInbox=await inbox(0);
  assert.equal((await inventory()).total,0);
  assert.equal((await runs()).length,0);
  record('empty_baseline',{inboxCursor:initialInbox.cursor});
  const schedule=await http('/v1/schedules',key,'POST',{
    workflow_id:created.id,cron:'* * * * *',timezone:'UTC',execution_mode:'dev',paused:true,input:{units:17},
  },201);
  schedulePath='/v1/schedules/'+schedule.id;
  async function listAndCheck(paused, input) {
    const listed=await inventory();
    assert.equal(listed.total,1);
    const observed=listed.schedules[0];
    assert.equal(observed.id,schedule.id);
    assert.equal(observed.workflow_id,created.id);
    assert.equal(observed.paused,paused);
    assert.deepEqual(observed.input,input);
    return observed;
  }
  async function change(patch) {return http(schedulePath,key,'PUT',patch);}
  record('create_paused_and_list',{http:201,schedule:await listAndCheck(true,{units:17})});
  await change({paused:false});
  record('resume_and_list',{http:200,schedule:await listAndCheck(false,{units:17})});

  const seen=new Set();
  async function observation(label, status, units) {
    const deadline=Date.now()+100000;
    do {
      const executions=await runs();
      const row=executions.filter(run=>!seen.has(run.id)&&['succeeded','failed','timed_out','aborted'].includes(run.status)).at(-1);
      if (row) {
        const detail=await http('/v1/executions/'+row.id,key);
        const history=(await http(workflowPath+'/schedule-occurrences',key)).items;
        const linked=history.find(item=>item.execution_id===row.id);
        if (!linked) {await sleep(1500); continue;}
        const steps=(await http('/v1/executions/'+row.id+'/steps',key)).items;
        const observed=steps.find(item=>item.step_key==='stock');
        seen.add(row.id);
        record(label,{execution:row.id,status:detail.status,source:detail.request_source,
          occurrence:linked.id,dueAt:linked.due_at,stepStatus:observed?.status,output:observed?.output_preview??null});
        assert.equal(linked.schedule_id,schedule.id);
        assert.equal(detail.request_source,'scheduler');
        assert.equal(detail.status,status);
        if (status==='succeeded') assert.deepEqual(observed.output_preview,{units});
        return {id:row.id, value:observed?.output_preview?.units};
      }
      await sleep(1600);
    } while (Date.now()<deadline);
    throw Error('Timed out waiting for '+label);
  }
  const baseline=await observation('baseline','succeeded',17);
  const same=await observation('unchanged','succeeded',17);
  report.comparisons.push({baseline:baseline.value,unchanged:same.value,changed:false});
  await change({paused:true});
  await listAndCheck(true,{units:17});
  const pausedIds=(await runs()).map(row=>row.id);
  const due=Math.floor(Date.now()/60000)*60000+60000;
  await sleep(Math.max(0,due+4500-Date.now()));
  assert.deepEqual((await runs()).map(row=>row.id),pausedIds);
  record('pause_spans_due',{dueAt:new Date(due).toISOString(),executionCount:pausedIds.length});
  await change({input:{units:23}});
  record('business_input_changed',{before:17,after:23,sameWorkflowVersion:version,
    schedule:await listAndCheck(true,{units:23})});
  await change({paused:false});
  await listAndCheck(false,{units:23});
  const changed=await observation('changed','succeeded',23);
  report.comparisons.push({before:same.value,after:changed.value,changed:true});
  await change({input:{units:23,unavailable:true}});
  const failure=await observation('unavailable','failed');
  await change({input:{units:23}});
  let notice;
  for (let attempt=0;attempt<20&&!notice;attempt++) {
    notice=(await inbox(initialInbox.cursor)).items.find(item=>item.resource_id===failure.id&&item.event_type==='execution.failed');
    if (!notice) await sleep(1000);
  }
  assert.ok(notice,'Scheduled failed execution has no correlated inbox event');
  assert.equal(notice.read,false);
  const ack=await http('/v1/notifications/inbox/ack',key,'POST',{up_to_cursor:notice.id});
  const readback=(await inbox(initialInbox.cursor)).items.find(item=>item.id===notice.id);
  assert.ok(ack.acked>=1);
  assert.equal(readback.read,true);
  record('failure_acknowledged',{eventId:notice.id,execution:failure.id,acked:ack.acked,read:readback.read});
  await observation('next_observation','succeeded',23);
  const final=(await inbox(initialInbox.cursor)).items.filter(item=>item.resource_id===failure.id&&item.event_type==='execution.failed');
  assert.equal(final.length,1);
  assert.equal(final[0].read,true);
  report.status='passed';
  record('complete',{failureInboxRows:final.length,fixture:'Approved local transform; synthetic stock is injected as schedule input'});
} catch(error) {
  report.status='incomplete';
  record('error',{type:error.name,message:String(error.message).slice(0,700)});
  process.exitCode=1;
} finally {
  if (schedulePath) {
    try {await http(schedulePath,key,'PUT',{paused:true}); record('schedule_paused_for_teardown');}
    catch {report.status='incomplete'; record('schedule_pause_cleanup_failed'); process.exitCode=1;}
  }
}
