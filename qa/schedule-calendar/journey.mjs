import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report={release:process.env.QA_RELEASE_TAG,goal:'Exclude a calendar date while preserving the ordinary schedule, then clear the exception and observe a real scheduler run.',status:'inconclusive',http:[]};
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
  const end=Date.now()+155000;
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
    name:'Warehouse calendar exception',slug:'warehouse-calendar-exception',
    steps:[{id:'result',kind:'transform',expression:'return 17;'}],
  }},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const grant=await page.evaluate(async({path,body})=>{
    const session=await(await fetch('/v1/cockpit/bootstrap')).json();
    const r=await fetch(path+'/execution-authorities',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(body)});
    const v=await r.json();
    return {http:r.status,id:v.id,code:v.code??null};
  },{path,body:{workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
    valid_from:preview.suggested_bounds.valid_from,valid_until:new Date(Date.now()+900000).toISOString(),max_runs:4,activation:{expected_current_version_id:null}}});
  report.approval=grant;
  assert.equal(grant.http,201);
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',dateStyle:'short'}).format(new Date());
  const cron='* * * * *';
  const schedule=await api('POST','/v1/schedules',{workflow_id:draft.workflow_id,cron,timezone:'Europe/Berlin',execution_mode:'dev',input:{skip_dates:[day]}},201);
  id=schedule.id;
  report.schedule={id,cron,timezone:'Europe/Berlin',excluded_date:day};
  const history=()=>api('GET',path+'/schedule-occurrences');
  const executions=()=>api('GET','/v1/executions?workflow_id='+draft.workflow_id);
  const catalog=async()=> (await api('GET','/v1/schedules?workflow_id='+draft.workflow_id)).schedules.find((r)=>r.id===id);
  assert.deepEqual((await catalog()).input,{skip_dates:[day]});
  report.before={schedule:await catalog(),occurrences:(await history()).items,executions:(await executions()).items};
  save();
  const excluded=await observe(async()=>{
    const rows=(await history()).items;
    report.last_history=rows;
    return rows.find((r)=>r.schedule_id===id&&r.reason_code==='calendar_skip_date');
  },'calendar exclusion receipt');
  report.excluded=excluded;
  assert.equal(excluded.state,'skipped');
  assert.equal(excluded.execution_id,null);
  assert.deepEqual((await executions()).items,[]);
  await page.goto(new URL('/cockpit/workflows/'+draft.workflow_id,base).href);
  await page.getByRole('tab',{name:'Schedule',exact:true}).click();
  const section=page.getByTestId('schedule-history');
  await section.getByText(/this day is excluded/i).first().waitFor();
  report.exclusion_visible=await section.innerText();
  await shot('calendar-excluded');
  save();
  await api('PUT','/v1/schedules/'+id,{input:{}});
  const adjusted=await catalog();
  assert.deepEqual(adjusted.input,{});
  assert.equal(adjusted.cron,cron);
  assert.equal(adjusted.timezone,'Europe/Berlin');
  assert.equal(adjusted.paused,false);
  report.adjusted=adjusted;
  const allowed=await observe(async()=>{
    const rows=(await history()).items;
    report.last_history=rows;
    return rows.find((r)=>r.schedule_id===id&&r.run_outcome==='succeeded'&&Date.parse(r.last_due_at??r.due_at)>Date.parse(excluded.due_at));
  },'ordinary run after clearing exception');
  const execution=await api('GET','/v1/executions/'+allowed.execution_id);
  const steps=await api('GET','/v1/executions/'+allowed.execution_id+'/steps');
  assert.equal(execution.request_source,'scheduler');
  assert.deepEqual(execution.input,{});
  assert.equal(steps.items.find((step)=>step.step_key==='result')?.output_preview,17);
  report.allowed={occurrence:allowed,execution_id:execution.id,source:execution.request_source,output:17};
  await page.reload();
  await page.getByRole('tab',{name:'Schedule',exact:true}).click();
  await section.getByText(/on time|several missed times/i).first().waitFor();
  report.final_history_visible=await section.innerText();
  await section.getByText(/this day is excluded/i).first().waitFor();
  await shot('calendar-skip-and-run');
  report.status=Date.parse(allowed.due_at)>Date.parse(excluded.due_at)?'passed':'failed';
  if(report.status==='failed'){
    report.calendar_discrepancy='A skipped due time reappeared as the start of a merged missed-run occurrence after removing the exception.';
    process.exitCode=1;
  }
  save();

  const renew={goal:'Review renewal, cancel without changing the existing approval, then confirm and verify a new authority.',status:'inconclusive'};
  report.renewal=renew;
  try {
    await page.goto(new URL('/cockpit/workflows/'+draft.workflow_id,base).href);
    const renewButton=page.getByTestId('workflow-expiry-strip-renew');
    const authorities=()=>api('GET',path+'/execution-authorities');
    const before=await authorities();
    assert.ok(before.items.some((row)=>row.id===grant.id));
    const grantWrites=[];
    page.on('request',(request)=>{
      if(request.method()==='POST'&&new URL(request.url()).pathname===path+'/execution-authorities')grantWrites.push(request);
    });
    await renewButton.click();
    const dialog=page.getByTestId('authority-grant-dialog');
    await dialog.waitFor();
    await shot('renewal-before-cancel');
    await page.getByTestId('authority-grant-cancel').click();
    await dialog.waitFor({state:'hidden'});
    const afterCancel=await authorities();
    assert.equal(grantWrites.length,0);
    assert.deepEqual(afterCancel.items.map((row)=>row.id),before.items.map((row)=>row.id));
    renew.cancel={authority_ids:afterCancel.items.map((row)=>row.id),grant_posts:0};
    await renewButton.click();
    await page.getByTestId('authority-limit-runs').fill('6');
    const approve=page.getByTestId('authority-grant-confirm');
    const [result]=await Promise.all([
      page.waitForResponse((r)=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/execution-authorities'),
      approve.click(),
    ]);
    const body=await result.json();
    renew.confirm={http:result.status(),authority_id:body.id,code:body.code??null};
    assert.equal(result.status(),201);
    assert.notEqual(body.id,grant.id);
    const after=await authorities();
    assert.ok(after.items.some((row)=>row.id===body.id&&row.workflow_version_id===draft.version_id&&row.max_runs===6));
    await dialog.waitFor({state:'hidden'});
    await shot('renewal-confirmed');
    renew.status='passed';
  } catch(error) {
    renew.diagnostic=String(error.message).replaceAll(base.origin,'[loopback]').slice(0,700);
    process.exitCode=1;
  }

} catch(error) {
  report.diagnostic=String(error.message).replaceAll(base.origin,'[loopback]').slice(0,600);
  process.exitCode=1;
} finally {
  save();
  await browser?.close();
  if(id) await api('PUT','/v1/schedules/'+id,{paused:true});
  save();
}
