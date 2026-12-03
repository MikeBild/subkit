import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');
const { QA_BASE: base, QA_BOOTSTRAP: bootstrap, QA_PROJECT_KEY, QA_GATEWAY_PORT }=process.env;
const { issuer, subjects, tokens, gatewayBearer }=JSON.parse(readFileSync('session.json'));
const gateway='http://127.0.0.1:'+QA_GATEWAY_PORT;
const product='delivery-app';
const report={release:PIN.tag,product,subjects,approvals:[],receipts:[],http:[]};
let admin, browser;
let stage='bootstrap';
async function call(path,expected,{key=admin,method='GET',body}={}){
  const response=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body&&JSON.stringify(body)});
  const value=await response.json().catch(()=>null);
  report.http.push({path,method,http:response.status,...(!response.ok?{code:value?.code,error:value?.message}: {})});
  assert.ok([expected].flat().includes(response.status),method+' '+path+' HTTP '+response.status+' '+(value?.message??''));
  return value;
}
const post=(path,body,expected=200)=>call(path,expected,{method:'POST',body});
async function setting(path,value){
  await call('/v1/settings/'+path,200,{method:'PUT',body:{value}});
  for(let i=0;i<20;i++){
    const row=await call('/v1/settings/'+path,200);
    if(JSON.stringify(row.value)===JSON.stringify(value) || path!=='egress.mode') return;
    await delay(500);
  }
  throw new Error('setting did not take effect: '+path);
}
async function page(){
  const p=await browser.newPage({locale:'en-US',viewport:{width:1350,height:1000}});
  await p.context().route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  p.setDefaultTimeout(12000);
  return p;
}
async function publish(owner,connector,action){
  const saving=action==='save';
  const {workflow_id,version_id}=await post('/v1/workflows/drafts',{definition:{
    name:saving?'Save delivery preference':'Read delivery preference',slug:action+'-delivery-preference',
    product_id:product,required_caller_kind:'user',execution_privacy:'sensitive',
    input_schema:saving?{type:'object',required:['method'],properties:{method:{type:'string',enum:['doorstep','locker']}},additionalProperties:false}:
      {type:'object',additionalProperties:false},
    steps:[{id:'rpc',kind:'request',method:'POST',connector_id:connector,
      path:'/rest/v1/rpc/'+action+'_delivery_preference',side_effects:saving?'write':'read',
      body:{caller_id:'${caller.subject}',...(saving?{delivery_method:'${input.method}'}:{})},
      boundary:{variables:{},max_body_bytes:1024,max_calls:1}}],
    output_transform:'$scope.rpc.data',
  }},201);
  const w='/v1/workflows/'+workflow_id;
  const preview=await call(w+'/versions/'+version_id+'/authority-preview?environment=dev',200);
  report.approvals.push({action,id:workflow_id,version:version_id,eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues});
  assert.equal(preview.eligible_for_repeated_runs,true,JSON.stringify(preview.manifest?.issues));
  await owner.goto(base+'/cockpit/workflows/'+workflow_id+'#workflow-automation');
  await owner.getByTestId('workflow-automation').getByRole('button',{name:/approve/i}).first().click();
  const grant=owner.getByTestId('authority-grant-confirm').filter({visible:true}).first();
  await grant.waitFor();
  await owner.screenshot({path:action+'-approval.png',mask:[owner.getByText(/qa-delivery-admin@example\.test/)]});
  const [approved]=await Promise.all([owner.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===w+'/execution-authorities'),grant.click()]);
  report.approvals.at(-1).http=approved.status();
  assert.ok(approved.ok(),'Cockpit approval HTTP '+approved.status());
  assert.equal((await call(w,200)).current_version_id,version_id);
  return workflow_id;
}
async function customer(workflow, idx, action, method, input){
  const key=tokens[idx];
  const receipt={subject:subjects[idx],action,expected:method};
  report.receipts.push(receipt);
  const run=await call('/v1/executions',[200,202],{key,method:'POST',body:{
    workflow_id:workflow,async:true,idempotency_key:randomUUID(),input}});
  const id=run.execution_id;
  receipt.id=id;
  assert.ok(id);
  const endpoint='/v1/executions/'+id;
  let row;
  for(let attempt=0;attempt<40;attempt++){
    row=await call(endpoint,200,{key});
    if(!['queued','pending','running'].includes(row.status)) break;
    await delay(300);
  }
  receipt.execution={status:row.status,outcome:row.outcome?.kind,error:row.error?.code};
  assert.equal(row.status,'succeeded');
  assert.equal(row.outcome.kind,'succeeded');
  const result=(await call(endpoint+'/result',200,{key})).result;
  receipt.result=result;
  assert.equal(result?.method,method);
  assert.equal(result?.confirmation,(action==='save'?'Delivery preference saved: ':'Saved delivery preference: ')+method);
  assert.deepEqual(Object.keys(result).sort(),['confirmation','method']);
  const app=await page();
  try {
    await app.setContent('<main><h1>Delivery preferences</h1><p role="status"></p></main>');
    await app.getByRole('status').evaluate((element,value)=>{element.textContent=value;},result.confirmation);
    receipt.visible=await app.getByRole('status').innerText();
    assert.equal(receipt.visible,result.confirmation);
    await app.screenshot({path:'customer-'+(idx+1)+'-'+action+'.png'});
  } finally {await app.context().close();}
}
try{
  const boot=await call('/v1/bootstrap/complete',200,{key:null,method:'POST',
    body:{token:bootstrap,admin_email:'qa-delivery-admin@example.test',tenant_name:'Synthetic delivery team',llm_provider:'mock',llm_api_key:'mock'}});
  admin=boot.api_key;
  stage='connector setup';
  await setting('egress.mode','permissive');
  const conn=await post('/v1/connectors',{
    name:'Synthetic Supabase project',slug:'supabase',driver:'http',auth_type:'header',environment:'dev',
    template_slug:'supabase',template_source:'builtin',base_url:gateway,
    config:{probe_endpoint:{method:'POST',path:'/rest/v1/rpc/ready'}},
  },201);
  await post('/v1/connectors/'+conn.id+'/credentials',{mode:'header',headers:{
    apikey:QA_PROJECT_KEY,Authorization:'Bearer '+gatewayBearer}},201);
  const probe=await post('/v1/connectors/'+conn.id+'/test',{});
  report.connector={template:'supabase',probe:probe.ok,code:probe.error?.code};
  assert.equal(probe.ok,true);
  stage='Cockpit owner approval';
  const personal=await post('/v1/identity/api-keys',{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic delivery owner',
    expires_at:new Date(Date.now()+1800000).toISOString()},201);
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium'});
  const owner=await page();
  await owner.goto(base);
  await owner.getByTestId('auth-provider-api-key').click();
  const field=owner.locator('input[name=api_key]').filter({visible:true}).first();
  await field.fill(personal.plaintext_key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await owner.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=owner.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:2500}).then(()=>true,()=>false)) await skip.click();
  const save=await publish(owner,conn.id,'save');
  const read=await publish(owner,conn.id,'read');
  stage='product and OIDC configuration';
  const runtime=await call('/v1/settings/runtime',200);
  const saved=await call('/v1/settings',200,{method:'PATCH',body:{
    scope:'global',expected_revision:runtime.saved_revision,
    changes:{
      products:{[product]:{execution_environment:'dev',assistant_workflow_id:save,budget_bucket:'delivery'}},
      'auth.providers':[
        {protocol:'api_key',id:'api-key',label:'SubKit API key'},
        {protocol:'oidc_bearer',id:'delivery-accounts',label:'Delivery account',issuer_url:issuer,
          jwks_uri:issuer+'/.well-known/jwks.json',audience:product,algorithms:['ES256'],
          product_id:product,tenant_slug:'synthetic-delivery-team',required_claims:[{path:'idp',equals:'fixture'}],
          reject_anonymous:true,clock_tolerance_s:30},
      ],
    },
  }});
  const revision=saved.saved_revision;
  assert.ok(Number.isInteger(revision),'No saved revision');
  const active=await post('/v1/settings/revisions/'+revision+'/activate',{});
  const reread=await call('/v1/settings/runtime',200);
  report.configuration={revision,status:active.activation_status,active_revision:reread.active_revision,
    restart_fields:active.pending_restart_fields};
  assert.equal(active.activation_status,'active');
  assert.equal(reread.active_revision,revision);
  for(let i=0;i<30;i++){
    const providers=await call('/v1/settings/auth.providers',200);
    report.configuration.providers=providers.value.map(provider=>({
      id:provider.id,protocol:provider.protocol,issuer_matches:provider.issuer_url===issuer}));
    if(report.configuration.providers.some(provider=>provider.protocol==='oidc_bearer'&&provider.issuer_matches)) break;
    await delay(1000);
  }
  assert.ok(report.configuration.providers.some(provider=>provider.protocol==='oidc_bearer'&&provider.issuer_matches),
    'Active revision was acknowledged but configured OIDC issuer was absent from effective settings');
  stage='ordinary authenticated customer save and reopen';
  await customer(save,0,'save','locker',{method:'locker'});
  await customer(save,1,'save','doorstep',{method:'doorstep'});
  await customer(read,0,'read','locker',{});
  await customer(read,1,'read','doorstep',{});
  report.status='passed';
}catch(error){
  report.status='blocked';
  report.stage=stage;
  report.error=String(error.message).split('\n')[0].slice(0,750);
  console.error(stage,report.error);
  process.exitCode=1;
}finally{
  await browser?.close();
  writeFileSync('observations.json',JSON.stringify(report,null,2)+'\n');
}
