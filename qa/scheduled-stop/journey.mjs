import http from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import { PIN } from '../release-pin.mjs';

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const report={release:PIN.tag,goal:'Stop a scheduled dispatch after reservation while a downstream verification request is held, then observe the next occurrence.',status:'inconclusive',http:[]};
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
let key;
let browser;
let id;
const servers=[];
const receipts=[];
let releaseBarrier;
const barrier=new Promise(resolve=>{releaseBarrier=resolve;});
const receiverSave=()=>writeFileSync('evidence/receivers.json',JSON.stringify(receipts,null,2)+'\n');
const event=(type,details={})=>{receipts.push({type,at:new Date().toISOString(),...details});receiverSave();};
async function api(method,path,body,expected=200) {
  const response=await fetch(new URL(path,base),{method,headers:{'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(method!=='GET'||response.status!==expected)report.http.push({method,path,status:response.status,code:result.code??null});
  assert.equal(response.status,expected,method+' '+path+' '+(result.code??''));
  return result;
}
async function observe(read,description,limit=140000) {
  const end=Date.now()+limit;
  let value;
  do {
    value=await read();
    if(value)return value;
    await delay(300);
  } while(Date.now()<end);
  throw Error('Observation timed out: '+description);
}
async function receiver(handle) {
  const server=http.createServer(async (req,res)=>{
    try {
      let raw='';
      for await(const chunk of req) raw+=chunk;
      const body=raw?JSON.parse(raw):null;
      const send=(status,value)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(value));
      await handle(req,body,send,res);
    } catch {
      res.writeHead(400).end();
    }
  });
  servers.push(server);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return 'http://127.0.0.1:'+server.address().port;
}
const reserveOrigin=await receiver(async(req,body,send)=>{
  if(req.method!=='POST'||req.url!=='/reserve'||body?.warehouse!=='synthetic') return send(404,{error:'bad fixture request'});
  const order='QA-ORDER-'+(1+receipts.filter(x=>x.type==='reserved').length);
  event('reserved',{order,warehouse:body.warehouse});
  send(201,{order});
});
const fulfillmentOrigin=await receiver(async(req,body,send,res)=>{
  if(req.method!=='POST'||!/^QA-ORDER-[0-9]+$/.test(body?.order??'')) return send(404,{error:'bad fixture request'});
  if(req.url==='/verify'){
    event('verification_entered',{order:body.order});
    if(body.order==='QA-ORDER-1'){
      res.on('close',()=>event('first_verification_connection_closed',{order:body.order}));
      await barrier;
    }
    if(!res.destroyed){event('verification_replied',{order:body.order});send(200,{order:body.order,verified:true});}
  } else if(req.url==='/ship'&&body.verified===true){
    event('shipped',{order:body.order});send(201,{order:body.order});
  } else send(404,{error:'bad fixture route'});
});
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
  await api('PUT','/v1/settings/egress.mode',{value:'permissive'});
  await observe(async()=>(await api('GET','/v1/settings/egress.mode')).value==='permissive','egress configuration',15000);
  const connector=async(slug,base_url)=>api('POST','/v1/connectors',{
    name:slug,slug,environment:'dev',driver:'http',auth_type:'none',base_url,
  },201);
  const reserve=await connector('synthetic-reservation',reserveOrigin);
  const fulfillment=await connector('synthetic-fulfillment',fulfillmentOrigin);
  const request=(id,connector_id,path,body,side_effects)=>({
    id,kind:'request',connector_id,path,method:'POST',body,side_effects,timeout_ms:50000,max_retries:0,
    boundary:{variables:{},max_body_bytes:1024,max_calls:1},
  });
  const draft=await api('POST','/v1/workflows/drafts',{definition:{
    name:'Warehouse scheduled dispatch',slug:'warehouse-scheduled-dispatch',timeout_ms:55000,
    steps:[
      request('reserve',reserve.id,'/reserve',{warehouse:'synthetic'},'write'),
      request('verify',fulfillment.id,'/verify','${scope.reserve.data}','read'),
      request('ship',fulfillment.id,'/ship','${scope.verify.data}','write'),
    ],
  }},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  report.approval_preview={eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues};
  save();
  assert.equal(preview.eligible_for_repeated_runs,true);
  await page.goto(base.origin+'/cockpit/workflows/'+draft.workflow_id+'#workflow-automation');
  await page.getByTestId('workflow-automation').getByRole('button',{name:/approve/i}).first().click();
  await page.getByTestId('authority-grant-dialog').waitFor();
  const [approval]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/execution-authorities'),
    page.getByTestId('authority-grant-confirm').filter({visible:true}).first().click(),
  ]);
  report.approval={http:approval.status(),code:(await approval.json()).code??null};
  assert.equal(approval.status(),201);
  const schedule=await api('POST','/v1/schedules',{
    workflow_id:draft.workflow_id,cron:'* * * * *',timezone:'UTC',execution_mode:'dev',input:{},
  },201);
  id=schedule.id;
  const occurrences=async()=>(await api('GET',path+'/schedule-occurrences')).items.filter(row=>row.schedule_id===id);
  const execution=async run=>api('GET','/v1/executions/'+run);
  const steps=async run=>(await api('GET','/v1/executions/'+run+'/steps')).items
    .map(({step_key,status,output_preview,error})=>({step_key,status,output_preview,error_code:error?.code??null}));
  const first=await observe(async()=>(await occurrences()).find(row=>row.execution_id),'first scheduler occurrence');
  const run=first.execution_id;
  report.first={occurrence:first};
  await observe(async()=>{
    const receipt=receipts.find(x=>x.type==='verification_entered'&&x.order==='QA-ORDER-1');
    if(receipt) return receipt;
    const current=await execution(run);
    if(['failed','succeeded','aborted','cancelled'].includes(current.status)){
      report.first.early={status:current.status,steps:await steps(run)};
      throw Error('First occurrence ended before reaching the fixture barrier');
    }
  },'held verification',55000);
  assert.deepEqual(receipts.map(x=>x.type),['reserved','verification_entered']);
  const original=await execution(run);
  assert.equal(original.request_source,'scheduler');
  assert.equal(original.status,'running');
  report.first.before={status:original.status,source:original.request_source,steps:await steps(run)};
  save();
  const detailUrl=base.origin+'/cockpit/runs/'+run;
  await page.goto(detailUrl);
  await page.getByRole('button',{name:'Stop this run',exact:true}).click();
  const confirm=page.getByRole('button',{name:'Stop run',exact:true});
  await confirm.waitFor();
  await shot('stop-confirm');
  const [cancel]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/executions/'+run+'/cancel'),
    confirm.click(),
  ]);
  report.stop={http:cancel.status(),code:(await cancel.json().catch(()=>null))?.code??null};
  event('operator_stop_response',{http:cancel.status()});
  save();
  assert.ok(cancel.ok(),'Visible stop returned '+cancel.status());
  // The fixture cannot auto-release. Require the stop to reach terminal while held.
  try{
    const terminal=await observe(async()=>{
      const row=await execution(run);
      return ['aborted','cancelled','failed','succeeded','timed_out'].includes(row.status)&&row;
    },'terminal state with verification held',18000);
    report.first.terminalBeforeRelease=terminal.status;
    event('terminal_observed_while_held',{status:terminal.status});
  } catch(error){report.first.terminalWait=error.message;}
  event('barrier_released');
  releaseBarrier();
  const stopped=await observe(async()=>{
    const row=await execution(run);
    return ['aborted','cancelled','failed','succeeded','timed_out'].includes(row.status)&&row;
  },'terminal stopped execution',40000);
  report.first.after={status:stopped.status,steps:await steps(run)};
  await page.reload();
  await page.getByTestId('run-detail-body').waitFor();
  await page.getByText(/reserve/i).first().waitFor();
  report.first.visible=(await page.getByTestId('run-detail-body').innerText()).replaceAll('scheduler@example.test','[operator]').slice(0,1800);
  await shot('stopped-run');
  save();
  const stillScheduled=(await api('GET','/v1/schedules?workflow_id='+draft.workflow_id)).schedules.find(row=>row.id===id);
  report.scheduleAfterStop={paused:stillScheduled.paused,cron:stillScheduled.cron};
  assert.equal(stillScheduled.paused,false);
  const second=await observe(async()=>(await occurrences()).find(row=>row.execution_id&&row.execution_id!==run),'next genuine scheduled occurrence');
  const completed=await observe(async()=>{
    const row=await execution(second.execution_id);
    return ['succeeded','failed','cancelled','aborted','timed_out'].includes(row.status)&&row;
  },'next occurrence terminal');
  report.second={occurrence:second,status:completed.status,source:completed.request_source,steps:await steps(second.execution_id)};
  assert.equal(Date.parse(second.due_at)-Date.parse(first.due_at),60000,'Expected the immediate next cron occurrence');
  await page.goto(base.origin+'/cockpit/runs/'+second.execution_id);
  await page.getByTestId('run-detail-body').waitFor();
  await shot('next-scheduled-run');
  await api('PUT','/v1/schedules/'+id,{paused:true});
  id=null;
  await delay(20000);
  report.observationWindowAfterPauseSeconds=20;
  report.finalReceipts=receipts;
  if (!['cancelled','aborted'].includes(report.first.terminalBeforeRelease) ||
      !['cancelled','aborted'].includes(stopped.status) ||
      receipts.some(x=>x.type==='shipped'&&x.order==='QA-ORDER-1')) report.status='failed';
  assert.ok(['cancelled','aborted'].includes(report.first.terminalBeforeRelease),'Stop did not reach terminal while held within 18 seconds');
  assert.ok(['cancelled','aborted'].includes(stopped.status),'Stopped run was '+stopped.status);
  assert.equal(report.first.after.steps.find(x=>x.step_key==='reserve')?.status,'succeeded');
  assert.match(report.first.visible,/succeeded/i);
  assert.equal(completed.request_source,'scheduler');
  assert.equal(completed.status,'succeeded');
  assert.deepEqual(receipts.filter(x=>x.type==='reserved').map(x=>x.order),['QA-ORDER-1','QA-ORDER-2']);
  assert.deepEqual(receipts.filter(x=>x.type==='shipped').map(x=>x.order),['QA-ORDER-2']);
  report.status='passed';
} catch(error){
  report.diagnostic=String(error.message).replace(/http:\/\/127\.0\.0\.1:\d+/g,'[loopback]').slice(0,1600);
  process.exitCode=1;
} finally{
  releaseBarrier();
  if(id) await api('PUT','/v1/schedules/'+id,{paused:true}).catch(()=>{});
  save();
  await browser?.close();
  for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
