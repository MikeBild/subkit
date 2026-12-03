import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const env=process.env;
const { chromium }=await import(env.QA_PLAYWRIGHT_MODULE?pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href:'playwright');
const base=new URL(env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report={release:env.QA_RELEASE_TAG,started:new Date().toISOString(),cases:[],http:[],status:'inconclusive'};
const save=()=>writeFileSync(join(env.QA_FIRST_OUTPUT,'observations.json'),JSON.stringify(report,null,2)+'\n');
const stamp=()=>new Date().toISOString();
let key,browser,page;
async function api(method,path,body,expected=200){
  const r=await fetch(new URL(path,base),{method,headers:{'content-type':'application/json',...(key&&{authorization:'Bearer '+key})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const json=await r.json();
  if(method!=='GET'||r.status!==expected)report.http.push({at:stamp(),method,path,status:r.status,code:json.code??null});
  assert.equal(r.status,expected,method+' '+path+' '+(json.code??''));
  return json;
}
const wfPath=w=>'/v1/workflows/'+w.workflow_id;
const daily=ms=>new Date(ms).getUTCMinutes()+' '+new Date(ms).getUTCHours()+' * * *';
const hhmm=ms=>new Date(ms).toISOString().slice(11,16);
const sameTime=(actual,ms)=>Date.parse(actual)===ms;
const errorText=error=>String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g,'[redacted-url]').slice(0,300);
async function grant(draft,previous=null){
  const path=wfPath(draft);
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const result=await page.evaluate(async({path,body})=>{
    const session=await (await fetch('/v1/cockpit/bootstrap')).json();
    const response=await fetch(path+'/execution-authorities',{method:'POST',
      headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(body)});
    const data=await response.json();
    return {status:response.status,id:data.id,code:data.code??null};
  },{path,body:{workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
    valid_from:preview.suggested_bounds.valid_from,valid_until:new Date(Date.now()+12*60000).toISOString(),
    max_runs:4,activation:{expected_current_version_id:previous}}});
  (report.approvals??=[]).push({workflow:draft.workflow_id,version:draft.version_id,previous,...result});
  assert.equal(result.status,201,result.code??'browser-session approval');
  return result.id;
}
const definition=(name,required=false)=>({
  name,slug:name.toLowerCase().replaceAll(' ','-'),
  input_schema:required?{type:'object',required:['batch'],properties:{batch:{type:'string'}}}:{type:'object'},
  steps:[{id:'result',kind:'transform',language:'javascript',
    expression:required?'return {batch:input.input.batch};':'return '+JSON.stringify({fixture:name})+';'}],
});
async function draft(name){
  const def=definition(name);
  const row=await api('POST','/v1/workflows/drafts',{definition:def},201);
  return {...row,name,authority:await grant(row)};
}
const make=(w,cron,input={})=>api('POST','/v1/schedules',{workflow_id:w.workflow_id,cron,timezone:'UTC',execution_mode:'dev',input},201);
const schedules=w=>api('GET','/v1/schedules?workflow_id='+w.workflow_id);
const history=w=>api('GET',wfPath(w)+'/schedule-occurrences');
const executions=w=>api('GET','/v1/executions?workflow_id='+w.workflow_id);
async function snapshot(w){
  const [s,h,e]=await Promise.all([schedules(w),history(w),executions(w)]);
  assert.equal(s.schedules.length,1);
  return {at:stamp(),schedule:s.schedules[0],occurrences:h.items,executions:e.items};
}
async function observe(deadline,description,read){
  do {
    const result=await read();
    if(result)return result;
    await delay(1800);
  }while(Date.now()<deadline);
  throw new Error('Timed out observing '+description);
}
async function prove(w,occurrence,expected){
  const path='/v1/executions/'+occurrence.execution_id;
  const [run,steps]=await Promise.all([api('GET',path),api('GET',path+'/steps')]);
  const output=steps.items.find(step=>step.step_key==='result')?.output_preview;
  assert.equal(run.status,'succeeded');
  assert.equal(run.request_source,'scheduler');
  assert.equal(run.workflow_id,w.workflow_id);
  assert.deepEqual(output,expected);
  return {occurrence,run:{id:run.id,workflow_id:run.workflow_id,version:run.workflow_version_id,
    input:run.input,status:run.status,source:run.request_source,output}};
}
async function schedulePage(w){
  await page.goto(new URL('/cockpit/workflows/'+w.workflow_id,base).href);
  await page.getByRole('tab',{name:'Schedule',exact:true}).click();

}
const shot=name=>page.screenshot({path:join(env.QA_FIRST_OUTPUT,name+'.png'),animations:'disabled',
  mask:[page.getByText(/@example\.test/).filter({visible:true})]});
const edit={id:'operator-move-one-workflow-schedule-preserving-sibling-dispatch',status:'inconclusive',
  expected:'Moving one workflow schedule displaces its original due time while the unchanged sibling still dispatches there.'};
const recover={id:'operator-repair-schedule-input-after-workflow-revision',status:'inconclusive',
  expected:'A newly required workflow input holds the existing schedule without a failed execution. Adding that input makes the same schedule run.'};
report.cases.push(edit,recover);
try{
  const owner=await api('POST','/v1/bootstrap/complete',{token:env.QA_FIRST_BOOTSTRAP,
    admin_email:'scheduler-owner@example.test',tenant_name:'Synthetic Dispatch QA',llm_provider:'mock',llm_api_key:'mock'});
  key=owner.api_key;
  const credential=await api('POST','/v1/identity/api-keys',{owner_kind:'user',owner_id:owner.user_id,
    name:'Disposable scheduling operator',expires_at:new Date(Date.now()+3600000).toISOString()},201);
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
  await context.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  page=await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base.href);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(credential.plaintext_key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true}),nav=page.getByTestId('nav-workflows').filter({visible:true});
  await skip.or(nav).first().waitFor();
  if(await skip.isVisible())await skip.click();
  await nav.first().waitFor();
  const a=await draft('Moved dispatch'), b=await draft('Unchanged sibling'), c=await draft('Repaired dispatch');
  const original=Math.floor(Date.now()/60000)*60000+120000;
  const moved=original+120000;
  const repairCron=new Date(original).getUTCMinutes()+','+new Date(moved).getUTCMinutes()+' * * * *';
  report.window={original:new Date(original).toISOString(),moved:new Date(moved).toISOString(),max_reconcile_wait_ms:70000};
  const originalA=await make(a,daily(original));
  const originalB=await make(b,daily(original));
  const originalC=await make(c,repairCron);
  edit.before={moved:await snapshot(a),sibling:await snapshot(b)};
  recover.before=await snapshot(c);
  assert.ok([edit.before.moved,edit.before.sibling,recover.before].every(s=>s.executions.length===0&&s.occurrences.length===0));

  const active=await api('GET',wfPath(c));
  const revised=await api('PUT',wfPath(c)+'/draft',{expected_draft_version_id:active.draft_version_id??null,
    expected_current_version_id:c.version_id,definition:definition(c.name,true)});
  const revisedAuthority=await grant(revised,c.version_id);
  recover.revision={old:c.version_id,new:revised.version_id,authority:revisedAuthority};

  edit.mutation=await api('PUT','/v1/schedules/'+originalA.id,{cron:daily(moved)});
  assert.ok(Date.now()<original-5000,'Schedule edit reached original dispatch boundary too late');
  edit.after={moved:await snapshot(a),sibling:await snapshot(b)};
  assert.equal(edit.after.moved.schedule.id,originalA.id);
  assert.equal(edit.after.moved.schedule.cron,daily(moved));
  assert.equal(edit.after.sibling.schedule.id,originalB.id);
  for(const field of ['cron','timezone','input','paused','updated_at'])
    assert.deepEqual(edit.after.sibling.schedule[field],edit.before.sibling.schedule[field]);
  try {
    await schedulePage(a);
    await shot('move-schedule-saved');
  }catch(error){edit.cockpit_capture=errorText(error);}
  save();

  const first=await observe(original+70000,'sibling dispatch and missing-input hold',async()=>{
    const [sa,sb,sc]=await Promise.all([snapshot(a),snapshot(b),snapshot(c)]);
    report.latest_first={moved:sa,sibling:sb,held:sc};
    const sibling=sb.occurrences.find(x=>x.run_outcome==='succeeded'&&sameTime(x.due_at,original));
    const hold=sc.occurrences.find(x=>x.reason_code==='input_required');
    return sibling&&hold?{sa,sb,sc,sibling,hold}:null;
  });
  edit.original_window={moved:first.sa,sibling:first.sb,
    sibling_result:await prove(b,first.sibling,{fixture:b.name})};
  recover.held={occurrence:first.hold,snapshot:first.sc};
  assert.equal(first.hold.schedule_id,originalC.id);
  assert.equal(first.hold.state,'held');
  assert.equal(first.hold.execution_id,null);
  assert.equal(first.sc.executions.length,0);
  assert.equal(first.sc.schedule.paused,false);
  try{
    await schedulePage(c);
    await shot('missing-input-held-history');
  }catch(error){recover.held.cockpit_capture=errorText(error);}
  recover.repair=await api('PUT','/v1/schedules/'+originalC.id,{input:{batch:'synthetic-batch-17'}});
  assert.equal(recover.repair.id,originalC.id);
  assert.equal(recover.repair.cron,repairCron);
  assert.equal(recover.repair.paused,false);
  assert.equal(recover.repair.input_error,null);
  save();

  const last=await observe(moved+70000,'edited and repaired scheduler dispatch',async()=>{
    const [sa,sb,sc]=await Promise.all([snapshot(a),snapshot(b),snapshot(c)]);
    report.latest_final={moved:sa,sibling:sb,repaired:sc};
    const edited=sa.occurrences.find(x=>x.run_outcome==='succeeded');
    const repaired=sc.occurrences.find(x=>x.run_outcome==='succeeded');
    return edited&&repaired?{sa,sb,sc,edited,repaired}:null;
  });
  edit.final={moved:last.sa,sibling:last.sb,moved_result:await prove(a,last.edited,{fixture:a.name})};
  recover.final={snapshot:last.sc,result:await prove(c,last.repaired,{batch:'synthetic-batch-17'})};
  assert.equal(recover.final.result.run.version,revised.version_id);
  assert.deepEqual(recover.final.result.run.input,{batch:'synthetic-batch-17'});
  assert.equal(last.repaired.schedule_id,originalC.id);
  recover.status='passed';
  edit.status=first.sa.executions.length===0&&first.sa.occurrences.length===0&&last.sa.executions.length===1&&
    last.sb.executions.length===1&&last.edited.schedule_id===originalA.id&&sameTime(last.edited.due_at,moved)?'passed':'failed';
  for(const [workflow,name] of [[a,'moved-dispatch-history'],[b,'sibling-dispatch-history'],[c,'repaired-dispatch-history']]){
    try{
      await schedulePage(workflow);
      await page.getByTestId('schedule-history').waitFor({timeout:3500});
      (report.cockpit_history??={})[name]=await page.getByTestId('schedule-history').innerText();
      await shot(name);
    }catch(error){
      (report.cockpit_capture_errors??={})[name]=errorText(error);
      const runId=({[a.workflow_id]:last.edited.execution_id,[b.workflow_id]:first.sibling.execution_id,
        [c.workflow_id]:last.repaired.execution_id})[workflow.workflow_id];
      await page.goto(new URL('/cockpit/runs/'+runId,base).href);
      await page.getByTestId('run-detail-steps').waitFor();
      await shot(name+'-run');
    }
  }
  report.status=edit.status==='passed'?'passed':'failed';
}catch(error){
  report.diagnostic=errorText(error);
  process.exitCode=1;
}finally{
  report.finished=stamp();
  save();
  await browser?.close();
}
