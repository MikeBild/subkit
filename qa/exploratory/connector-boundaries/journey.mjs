import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHmac,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const output=process.env.QA_VAULT_BUSINESS_OUTPUT;
const report={release:JSON.parse(process.env.QA_RELEASE).tag,goals:{},http:[],receipts:[]};
const save=()=>{
  const record=JSON.stringify(report,null,2);
  assert.ok(sessionSecrets.every(value=>!record.includes(value)),'Fixture secret leaked into evidence');
  writeFileSync(output+'/observations.json',record+'\n');
};

let holdResponse;
let armHold=false;
const receiver=createServer((request,response)=>{
  if (request.url==='/ready') {
    response.writeHead(200).end();
    return;
  }
  report.receipts.push({method:request.method,path:request.url});
  const complete=()=>response.writeHead(200,{'content-type':'application/json'}).end('{"delivered":true}');
  if (armHold) {
    armHold=false;
    holdResponse=complete;
  } else {
    complete();
  }
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
const provider='http://127.0.0.1:'+receiver.address().port;
const sessionSecrets=[readFileSync('bootstrap-token','utf8')];
const sanitized=value=>[...sessionSecrets,provider,base.origin].reduce((text,secret)=>text.replaceAll(secret,'[redacted]'),String(value));
let admin,browser,page;
async function api(method,path,key=admin,body,expected=200,environment){
  const response=await fetch(new URL(path,base),{method,signal:AbortSignal.timeout(14000),headers:{
    'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{}),
    ...(environment?{'x-subkit-environment':environment}:{}),
  },body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json().catch(()=>null);
  if(method!=='GET'||response.status!==expected)report.http.push({method,path:path.replace(/[a-f0-9-]{36}/g,'<id>'),
    status:response.status,code:data?.code??null,environment});
  if(expected!==null)assert.equal(response.status,expected,method+' '+path+' '+data?.code);
  return {status:response.status,data};
}
const body=async(...args)=>(await api(...args)).data;
async function goal(id,expected,run){
  const receipt={status:'inconclusive',expected};
  report.goals[id]=receipt;
  try{await run(receipt);receipt.status='passed';}
  catch(error){receipt.diagnostic=sanitized(error.message).slice(0,1050);process.exitCode=1;}
  finally{save();}
}
try{
  const boot=await body('POST','/v1/bootstrap/complete',null,{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'vault-operator@example.test',tenant_name:'Synthetic Vault business',llm_provider:'mock',llm_api_key:'mock'});
  sessionSecrets.push(boot.api_key);
  admin=(await body('POST','/v1/identity/api-keys',boot.api_key,{owner_kind:'user',owner_id:boot.user_id,name:'Synthetic Vault approver'},201)).plaintext_key;
  sessionSecrets.push(admin);
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??'/usr/bin/chromium'});
  async function login(key){
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav=page.getByTestId('nav-workflows').filter({visible:true});
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible())await skip.click();
  return page;
  }
  page=await login(admin);
  async function approve(workflow,env,maxRuns=8){
    const path='/v1/workflows/'+workflow.id;
    const preview=await body('GET',path+'/versions/'+workflow.current_version_id+'/authority-preview?environment='+env);
    const result=await page.evaluate(async({path,payload})=>{
      const {csrf_token}=await(await fetch('/v1/cockpit/bootstrap')).json();
      const res=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':csrf_token},
        body:JSON.stringify(payload)});
      const data=await res.json();
      return {http:res.status,code:data.code??null,id:data.id??null};
    },{path:path+'/execution-authorities',payload:{workflow_version_id:workflow.current_version_id,
      expected_manifest_digest:preview.digest,execution_environment:env,valid_from:preview.suggested_bounds.valid_from,
      valid_until:new Date(Date.now()+900000).toISOString(),max_runs:maxRuns}});
    report.http.push({operation:'human session approval',environment:env,http:result.http,code:result.code});
    assert.equal(result.http,201,'workflow approval '+env+' '+result.code);
    return result.id;
  }

  async function setMode(mode){
    await body('PUT','/v1/settings/egress.mode',admin,{value:mode});
    for(let attempt=0;attempt<30;attempt++){
      if((await body('GET','/v1/settings/egress.mode')).value===mode)return mode;
      await delay(300);
    }
    throw Error('Egress setting did not converge');
  }
  async function provision(slug,route){
    const connector=await body('POST','/v1/connectors',admin,{
      slug,name:slug,driver:'http',auth_type:'none',environment:'dev',base_url:provider,
      config:{probe_endpoint:{method:'GET',path:'/ready',expected_status:[200,200]}},
    },201);
    const workflow=await body('POST','/v1/workflows',admin,{name:slug,slug,steps:[{
      id:'deliver',kind:'request',connector_id:connector.id,path:route,method:'GET',
      boundary:{variables:{},max_body_bytes:0,max_calls:1},
    }]},201);
    await approve(workflow,'dev');
    return {connector,workflow};
  }
  async function start(workflow){
    const result=await api('POST','/v1/executions',admin,{source:'saved',workflow_id:workflow.id,input:{}},null,'dev');
    return {http:result.status,id:result.data?.execution_id,code:result.data?.code};
  }
  async function settle(started){
    if(!started.id)return started;
    const path='/v1/executions/'+started.id;
    for(let attempt=0;attempt<60;attempt++){
      const execution=await body('GET',path);
      if(['succeeded','failed','aborted','cancelled'].includes(execution.status)){
        const {items}=await body('GET',path+'/steps');
        return {...started,status:execution.status,version:execution.workflow_version_id,
          stepError:items[0]?.error?.code??null};
      }
      await delay(300);
    }
    throw Error('Execution did not settle');
  }
  const count=path=>report.receipts.filter(entry=>entry.path===path).length;
  await goal('connector-disable-bound-workflow-and-recover','An existing request can finish, an execution started after disable sends nothing, and re-enabling restores the same bound workflow.',async receipt=>{
    await setMode('permissive');
    const route='/disable-control';
    const {connector,workflow}=await provision('qa-disable-control',route);
    const connectorPath='/v1/connectors/'+connector.id;
    armHold=true;
    const pending=start(workflow);
    try{
      for(let attempt=0;attempt<40&&!holdResponse;attempt++)await delay(200);
      assert.ok(holdResponse,'Baseline request reached the receiver');
      await body('POST',connectorPath+'/disable');
      const disabled=await body('GET',connectorPath);
      const stopped=await settle(await start(workflow));
      receipt.disabled={enabled:disabled.enabled,stopped,receiverCount:count(route)};
    }finally{
      holdResponse?.();
      holdResponse=undefined;
      armHold=false;
    }
    receipt.inFlight=await settle(await pending);
    await body('POST',connectorPath+'/enable');
    const enabled=await body('GET',connectorPath);
    receipt.recovered={enabled:enabled.enabled,execution:await settle(await start(workflow)),receiverCount:count(route)};
    assert.equal(receipt.disabled.enabled,false);
    assert.equal(receipt.disabled.receiverCount,1);
    assert.ok(receipt.disabled.stopped.http>=400||receipt.disabled.stopped.status==='failed');
    assert.equal(receipt.inFlight.status,'succeeded');
    assert.equal(receipt.recovered.enabled,true);
    assert.equal(receipt.recovered.execution.status,'succeeded');
    assert.equal(receipt.recovered.execution.version,receipt.inFlight.version);
    assert.equal(receipt.recovered.receiverCount,2);
  });
  await goal('connector-egress-strict-blocks-loopback-target','Strict egress suppresses delivery to the loopback target. The same bound workflow delivers after restoring the permissive fixture mode.',async receipt=>{
    const route='/egress-control';
    await setMode('permissive');
    const {workflow}=await provision('qa-egress-control',route);
    const baseline=await settle(await start(workflow));
    receipt.baseline={execution:baseline,receiverCount:count(route)};
    await setMode('strict');
    receipt.strict={mode:(await body('GET','/v1/settings/egress.mode')).value,
      execution:await settle(await start(workflow)),receiverCount:count(route)};
    await setMode('permissive');
    receipt.recovered={execution:await settle(await start(workflow)),receiverCount:count(route)};
    assert.equal(baseline.status,'succeeded');
    assert.equal(receipt.baseline.receiverCount,1);
    assert.equal(receipt.strict.mode,'strict');
    assert.ok(receipt.strict.execution.http>=400||receipt.strict.execution.status==='failed');
    assert.equal(receipt.strict.receiverCount,1);
    assert.equal(receipt.recovered.execution.status,'succeeded');
    assert.equal(receipt.recovered.execution.version,baseline.version);
    assert.equal(receipt.recovered.receiverCount,2);
  });
  await goal('inbound-webhook-reject-wrong-signing-secret','A malformed authentication choice creates no execution while a fresh event authenticated with the configured key creates exactly one.',async receipt=>{
    const slug='qa-signature-control';
    const workflow=await body('POST','/v1/workflows',admin,{name:'Signature control',slug,steps:[{
      id:'receipt',kind:'transform',language:'javascript',expression:'"signature-control-delivered"',
    }]},201);
    await approve(workflow,'prod');
    const secret='whsec_'+randomBytes(32).toString('base64');
    const alternate='whsec_'+randomBytes(32).toString('base64');
    sessionSecrets.push(secret,alternate);
    const hook=await body('POST','/v1/webhooks/inbound',admin,{slug,workflow_id:workflow.id,verifier:'standard',secret,active:true},201);
    const reopened=await body('GET','/v1/webhooks/inbound/'+hook.id);
    const inventory=async()=> (await body('GET','/v1/executions?workflow_id='+workflow.id)).items.map(row=>row.id??row.execution_id);
    async function deliver(id,key){
      const payload=JSON.stringify({marker:'signature-control'});
      const time=Math.floor(Date.now()/1000);
      const signature=createHmac('sha256',key).update(id+'.'+time+'.'+payload).digest('base64');
      const res=await fetch(new URL('/v1/hooks/'+slug,base),{method:'POST',body:payload,signal:AbortSignal.timeout(14000),headers:{
        'content-type':'application/json','webhook-id':id,'webhook-type':'fixture.signature',
        'webhook-timestamp':String(time),'webhook-signature':'v1,'+signature,
      }});
      const data=await res.json();
      return {http:res.status,id:data.execution_id,accepted:data.accepted,reason:data.reason,code:data.code};
    }
    const before=await inventory();
    const wrong=await deliver('fixture-wrong-key',alternate);
    const afterWrong=await inventory();
    const right=await deliver('fixture-right-key',secret);
    const execution=await settle(right);
    const afterRight=await inventory();
    receipt.actual={bindingActive:reopened.active,before,wrong,afterWrong,right,execution,afterRight};
    assert.equal(reopened.active,true);
    assert.equal(wrong.http,401);
    assert.equal(wrong.id,undefined);
    assert.deepEqual(afterWrong,before);
    assert.equal(right.http,200);
    assert.equal(execution.status,'succeeded');
    assert.equal(execution.version,workflow.current_version_id);
    assert.deepEqual(afterRight,[right.id]);
  });
}catch(error){
  report.setup_error=sanitized(error.message);
  process.exitCode=1;
}finally{
  holdResponse?.();
  await browser?.close();
  await new Promise(resolve=>receiver.close(resolve));
  save();
}
