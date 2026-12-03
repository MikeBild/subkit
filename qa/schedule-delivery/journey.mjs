import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import { PIN } from '../release-pin.mjs';

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report={release:PIN.tag,goal:'Pause the workspace Inbox rule for scheduled failures, then resume it. Real failure runs stay recorded throughout and only active-rule failures reach the Inbox.',status:'inconclusive',http:[]};
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
let key;
let browser;
let id;
async function api(method,path,body,expected=200) {
  const response=await fetch(new URL(path,base),{method,headers:{'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(method!=='GET'||response.status!==expected)report.http.push({method,path,status:response.status,code:result.code??null});
  assert.equal(response.status,expected,method+' '+path+' '+(result.code??''));
  return result;
}
async function observe(read,description) {
  const end=Date.now()+170000;
  let value;
  do {
    value=await read();
    if(value)return value;
    await delay(2200);
  } while(Date.now()<end);
  throw Error('Observation timed out: '+description);
}
try {
  const boot=await api('POST','/v1/bootstrap/complete',{
    token:readFileSync('bootstrap-token','utf8'),admin_email:'scheduler@example.test',tenant_name:'Synthetic calendar',llm_provider:'mock',llm_api_key:'mock',
  });
  key=boot.api_key;
  const personal=await api('POST','/v1/identity/api-keys',{owner_kind:'user',owner_id:boot.user_id,name:'Calendar operator',
    expires_at:new Date(Date.now()+3600000).toISOString()},201);
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  const page=await browser.newPage({locale:'en-US',viewport:{width:1400,height:950}});
  page.setDefaultTimeout(9000);
  const shot=(name)=>page.screenshot({path:'evidence/'+name+'.png',mask:[
    page.locator('input[name=api_key]'),page.getByText('scheduler@example.test',{exact:false}).filter({visible:true}),
  ]});
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(personal.plaintext_key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  const nav=page.getByTestId('nav-workflows').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  const draft=await api('POST','/v1/workflows/drafts',{definition:{
    name:'Warehouse dispatch notice',slug:'warehouse-dispatch-notice',
    steps:[{id:'result',kind:'transform',expression:"throw new Error('Synthetic dispatch fixture rejected');"}],
  }},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const grant=await page.evaluate(async({path,body})=>{
    const session=await(await fetch('/v1/cockpit/bootstrap')).json();
    const r=await fetch(path+'/execution-authorities',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(body)});
    const v=await r.json();
    return {http:r.status,id:v.id,code:v.code??null};
  },{path,body:{workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
    valid_from:preview.suggested_bounds.valid_from,valid_until:new Date(Date.now()+900000).toISOString(),max_runs:5,activation:{expected_current_version_id:null}}});
  report.approval=grant;
  assert.equal(grant.http,201);
  const rules=async()=> (await api('GET','/v1/notifications/rules')).items;
  const inbox=async()=> {
    const response=await fetch(new URL('/v1/notifications/inbox?limit=100',base),{
      headers:{authorization:'Bearer '+personal.plaintext_key},signal:AbortSignal.timeout(15000),
    });
    assert.equal(response.status,200);
    return (await response.json()).items;
  };
  const rule=(await rules()).find((row)=>row.target_channel_id==='_inbox');
  assert.ok(rule?.active,'Default Inbox rule is active');
  const rulePath='/v1/notifications/rules/'+rule.id;
  report.rule={id:rule.id,name:rule.name,target:rule.target_channel_id};
  async function toggle(active) {
    await page.goto(new URL('/cockpit/settings?area=notifications',base).href);
    await page.getByRole('button',{name:'More options',exact:true}).click();
    const section=page.getByTestId('notifications-rules');
    await section.getByText('Notifications (default)',{exact:true}).first().click();
    const sheet=page.getByTestId('notifications-rule-sheet');
    await sheet.waitFor();
    const trigger=sheet.getByRole('button',{name:/more actions|more options/i}).first();
    await trigger.click();
    const [response]=await Promise.all([
      page.waitForResponse((r)=>r.request().method()==='PATCH'&&new URL(r.url()).pathname===rulePath),
      page.getByTestId('notifications-rule-toggle').click(),
    ]);
    report.http.push({surface:'cockpit',method:'PATCH',path:rulePath,status:response.status(),active,observed_at:new Date().toISOString()});
    assert.equal(response.status(),200);
    assert.equal((await rules()).find((r)=>r.id===rule.id).active,active);
    await sheet.waitFor({state:'hidden'});
    await shot(active?'inbox-rule-resumed':'inbox-rule-paused');
    save();
  }
  const recipientResponse=await fetch(new URL('/v1/identity/whoami',base),{headers:{authorization:'Bearer '+personal.plaintext_key}});
  assert.equal(recipientResponse.status,200);
  const recipient=await recipientResponse.json();
  assert.equal(recipient.id,boot.user_id);
  assert.equal((await inbox()).length,0);
  report.recipient={id:recipient.id,role:recipient.role_name,empty_before_schedule:true};
  await toggle(false);
  const schedule=await api('POST','/v1/schedules',{workflow_id:draft.workflow_id,cron:'* * * * *',timezone:'UTC',execution_mode:'dev',input:{}},201);
  id=schedule.id;
  const occurrences=async()=> (await api('GET',path+'/schedule-occurrences')).items;
  const failure=async(excluded)=>observe(async()=>{
    const rows=await occurrences();
    report.last_occurrences=rows;
    return rows.find((row)=>row.schedule_id===id&&row.execution_id!==excluded&&row.run_outcome==='failed');
  },'terminal scheduled failure');
  const checkFailure=async(occurrence)=>{
    const execution=await api('GET','/v1/executions/'+occurrence.execution_id);
    const steps=await api('GET','/v1/executions/'+execution.id+'/steps');
    assert.equal(execution.request_source,'scheduler');
    assert.equal(execution.status,'failed');
    assert.equal(steps.items[0].error.code,'transform_error');
    return {occurrence,source:execution.request_source,status:execution.status,error_code:steps.items[0].error.code};
  };
  const quiet=await failure(undefined);
  await delay(12000);
  report.suppressed=await checkFailure(quiet);
  report.suppressed.inbox_matches_before_resume=(await inbox()).filter((row)=>row.resource_id===quiet.execution_id);
  assert.deepEqual(report.suppressed.inbox_matches_before_resume,[]);
  save();
  await toggle(true);
  const delivered=await failure(quiet.execution_id);
  report.delivered=await checkFailure(delivered);
  const receipt=await observe(async()=> (await inbox()).find((row)=>row.resource_id===delivered.execution_id&&row.event_type==='execution.failed'),'recipient Inbox receipt');
  assert.equal(receipt.read,false);
  report.delivered.inbox={id:receipt.id,event_type:receipt.event_type,resource_id:receipt.resource_id,read:receipt.read};
  const fresh=await inbox();
  assert.deepEqual(fresh.filter((row)=>row.resource_id===delivered.execution_id).map((row)=>row.id),[receipt.id]);
  report.suppressed.inbox_matches_after_positive_control=fresh.filter((row)=>row.resource_id===quiet.execution_id).length;
  assert.equal(report.suppressed.inbox_matches_after_positive_control,0);
  await page.goto(new URL('/cockpit/workflows/'+draft.workflow_id,base).href);
  await page.getByRole('tab',{name:'Schedule',exact:true}).click();
  await page.getByTestId('schedule-history').getByText('Open the run',{exact:true}).first().waitFor();
  await shot('scheduled-failures-history');
  report.status='passed';
} catch(error) {
  report.diagnostic=String(error.message).replaceAll(base.origin,'[loopback]').replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,800);
  process.exitCode=1;
} finally {
  save();
  await browser?.close();
  if(id) await api('PUT','/v1/schedules/'+id,{paused:true});
  save();
}
