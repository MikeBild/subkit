import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';

const env=process.env, base=env.QA_BASE, out=env.QA_RUNTIME+'/evidence';
const leaf='/v1/settings/connectors.mcp.remote_tool_call_timeout_ms';
const report={release:JSON.parse(readFileSync(out+'/release.json','utf8')).tag,observations:[],receiver:[]};
let delayMs=150, browser, activeRead;
const now=()=>new Date().toISOString();
const tool={name:'read_stock_count',description:'Read the fixed count of seven boxed items',
  inputSchema:{additionalProperties:false,properties:{},type:'object'},annotations:{readOnlyHint:true}};
const server=createServer(async (req,res)=>{
  const send=(status,data)=>{res.writeHead(status,{'content-type':'application/json'});res.end(data?JSON.stringify(data):undefined);};
  if(req.method!=='POST'||req.url!=='/mcp') return send(405);
  let raw='';for await(const chunk of req) raw+=chunk;
  const msg=JSON.parse(raw);
  const reply=result=>send(200,{jsonrpc:'2.0',id:msg.id,result});
  if(msg.id===undefined) {
    if(msg.method==='notifications/cancelled'&&activeRead?.request_id===msg.params?.requestId) activeRead.cancellation_notification_at=now();
    return send(202);
  }
  if(msg.method==='initialize') return reply({protocolVersion:msg.params.protocolVersion,capabilities:{tools:{}},
    serverInfo:{name:'Synthetic stock count',version:'1.0.0'}});
  if(msg.method==='tools/list') return reply({tools:[tool]});
  if(msg.method!=='tools/call'||msg.params.name!==tool.name) return send(404);
  const row={call_id:'stock-'+(report.receiver.length+1),request_id:msg.id,started_at:now(),fixture_delay_ms:delayMs};
  activeRead=row;
  report.receiver.push(row);
  res.once('close',()=>{if(!res.writableFinished) row.transport_closed_at=now();});
  await pause(row.fixture_delay_ms);
  row.completed_at=now();
  row.work_completed=true;
  if(!res.destroyed) reply({content:[{type:'text',text:'Synthetic stock count: 7'}]});
  if(activeRead===row) activeRead=undefined;
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));

async function api(path,key,method='GET',body) {
  const response=await fetch(base+path,{method,headers:{'content-type':'application/json',
    ...(key?{authorization:'Bearer '+key}:{}),...(path==='/v1/executions'?{'x-subkit-environment':'dev'}:{})},
  body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  return {http:response.status,value:await response.json()};
}
async function checked(path,key,method,body,expected=200) {
  const {http,value}=await api(path,key,method,body);
  assert.equal(http,expected,method+' '+path+' '+(value.code??''));
  return value;
}
const save=()=>writeFileSync(out+'/observations.json',JSON.stringify(report,null,2)+'\n');
async function waitFor(read,accept,label) {
  for(let i=0;i<50;i++){const value=await read();if(accept(value))return value;await pause(200);}
  throw new Error('Timed out observing '+label);
}
try {
  report.stage='bootstrap';
  const boot=await checked('/v1/bootstrap/complete',null,'POST',{
    token:env.SUBKIT_BOOTSTRAP_KEY,admin_email:'qa-timeout@example.test',tenant_name:'QA timeout workspace',
    llm_provider:'mock',llm_api_key:'mock',
  });
  const key=(await checked('/v1/identity/api-keys',boot.api_key,'POST',{
    owner_kind:'user',owner_id:boot.user_id,name:'Synthetic timeout operator',
  },201)).plaintext_key;
  await checked('/v1/settings/egress.mode',key,'PUT',{value:'permissive'});
  const configure=async ms=>{
    const scoped=leaf+'?tenant='+boot.tenant_id;
    await checked(scoped,key,'PUT',{value:ms});
    await waitFor(()=>checked(scoped,key,'GET'),value=>value.value===ms,'effective timeout');
    const revision=(await checked('/v1/settings',key,'GET')).active_revision;
    await waitFor(()=>readFileSync('engine.private.log','utf8').split('\n').some(line=>{
      try {const event=JSON.parse(line);return event.action==='revision.applied'&&event.revision===revision;}
      catch {return false;}
    }),Boolean,'applied settings revision');
    (report.settings??=[]).push({effective_ms:ms,applied_at:now()});
  };
  await configure(1000);
  report.stage='bind and activate read workflow';
  const connector=await checked('/v1/connectors',key,'POST',{
    name:'Synthetic stock counter',slug:'qa-stock-counter',driver:'mcp',auth_type:'none',
    environment:'dev',base_url:'http://127.0.0.1:'+server.address().port+'/mcp',
    config:{mcp:{transport:'http',auth:{kind:'none'}}},
  },201);
  const workflow=await checked('/v1/workflows/drafts',key,'POST',{definition:{
    name:'Read synthetic stock count',slug:'qa-stock-timeout',
    steps:[{id:'count',kind:'request',connector_id:connector.id,max_retries:0,
      mcp:{operation:'call_tool',tool:tool.name,arguments:{},boundary:{effect:'read',variables:{},max_calls:1,
        descriptor:{input_schema_digest:createHash('sha256').update(JSON.stringify(tool.inputSchema)).digest('hex'),annotations:tool.annotations}}}}],
  }},201);
  const path='/v1/workflows/'+workflow.workflow_id;
  const preview=await checked(path+'/versions/'+workflow.version_id+'/authority-preview?environment=dev',key,'GET');
  const {chromium}=await import(env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:env.QA_CHROMIUM_EXECUTABLE});
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const input=page.locator('input[name=api_key]');
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true}).first();
  const nav=page.getByTestId('nav-workflows').filter({visible:true}).first();
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal(preview.eligible_for_repeated_runs,true,JSON.stringify(preview.manifest?.issues));
  report.approval=await page.evaluate(async({endpoint,payload})=>{
    const bootstrap=await fetch('/v1/cockpit/bootstrap',{headers:{'x-subkit-csrf':''}});
    if(!bootstrap.ok) return {stage:'bootstrap',http_status:bootstrap.status};
    const {csrf_token:csrf}=await bootstrap.json();
    const response=await fetch(endpoint,{method:'POST',
      headers:{'x-subkit-csrf':csrf,'content-type':'application/json'},body:JSON.stringify(payload)});
    return {stage:'approve and activate',http_status:response.status,...await response.json()};
  },{endpoint:path+'/execution-authorities',payload:{workflow_version_id:workflow.version_id,
    activation:{expected_current_version_id:null},expected_manifest_digest:preview.digest,execution_environment:'dev',
    valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,max_runs:3}});
  const {id:authority,http_status:approvalStatus,code:approvalCode}=report.approval;
  report.approval={http_status:approvalStatus,code:approvalCode??null};
  assert.equal(approvalStatus,201,JSON.stringify(report.approval));
  assert.ok(authority);
  assert.equal((await checked(path,key,'GET')).current_version_id,workflow.version_id);
  for(const [label,budget,delay,expectedStatus] of [['fast',1000,150,'succeeded'],
    ['slow',1000,2100,'failed'],['retuned',3500,2100,'succeeded']]) {
    report.stage=label;
    if(label==='retuned') await configure(budget);
    delayMs=delay;
    const startCalls=report.receiver.length;
    const start=performance.now();
    const submitted=await api('/v1/executions',key,'POST',{source:'saved',workflow_id:workflow.workflow_id,
      input:{},hold_writes:false,execution_authority_id:authority,idempotency_key:'timeout-'+label});
    const httpMs=Math.round(performance.now()-start);
    const id=submitted.value.execution_id;
    const row={label,budget_ms:budget,http_status:submitted.http,http_elapsed_ms:httpMs,execution_id:id};
    report.observations.push(row);save();
    assert.ok(id,'No execution ID: '+(submitted.value.code??''));
    const run=await waitFor(()=>checked('/v1/executions/'+id,key,'GET'),x=>['succeeded','failed','aborted'].includes(x.status),'terminal run');
    row.terminal_seen_ms=Math.round(performance.now()-start);
    row.terminal_seen_at=now();
    const steps=await checked('/v1/executions/'+id+'/steps',key,'GET');
    const step=steps.items.find(x=>x.step_key==='count');
    Object.assign(row,{status:run.status,version_id:run.workflow_version_id,step_status:step?.status,
      step_duration_ms:step?.duration_ms,error:step?.error,output:step?.output_preview??step?.result_preview});
    save();
    try {
      await page.goto(base+'/cockpit/runs/'+id);
      await page.getByTestId('run-detail-step-0').click();
      await page.getByTestId('run-step-technical-toggle').click();
      const detail=page.getByTestId(run.status==='failed'?'run-step-error':'run-step-output');
      await detail.waitFor();
      row.visible=await detail.innerText();
      await page.screenshot({path:out+'/'+label+'.png',animations:'disabled',
        mask:[page.getByText(/@example\.test/).filter({visible:true})]});
    } catch(error) {
      row.cockpit_error=String(error.message).slice(0,450);
    }
    await waitFor(()=>report.receiver.slice(startCalls),calls=>calls.length===1&&calls[0].work_completed,'single receiver completion');
    row.receiver_call_id=report.receiver[startCalls].call_id;
    save();
    assert.equal(run.workflow_version_id,workflow.version_id);
    assert.equal(run.status,expectedStatus);
    if(expectedStatus==='failed') {
      assert.equal(step.error?.code,'mcp_unavailable');
      assert.match(step.error?.message??'',/tim(?:e|ed)[ -]?out|time limit/i);
      assert.match(row.visible??'',/mcp_unavailable/);
      assert.ok(Date.parse(row.terminal_seen_at)<Date.parse(report.receiver[startCalls].completed_at));
    } else assert.match(row.visible??'',/Synthetic stock count: 7/);
  }
  report.status='passed';
  delete report.stage;
}catch(error){
  report.status='needs_triage';
  report.diagnostic=String(error.message).replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,1200);
  process.exitCode=1;
}finally{
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  save();
}
