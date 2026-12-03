import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const output=process.env.QA_VAULT_BUSINESS_OUTPUT;
const report={release:JSON.parse(process.env.QA_RELEASE).tag,goals:{},http:[],receipts:[]};
const save=()=>{
  const record=JSON.stringify(report,null,2);
  assert.ok([...keys.values(),...sessionSecrets].every(value=>!record.includes(value)),'Fixture secret leaked into evidence');
  writeFileSync(output+'/observations.json',record+'\n');
};
const business={
  alder:{path:'/renewals',result:{account:'Alder',renewals:['ALD-101','ALD-104']}},
  birch:{path:'/renewals',result:{account:'Birch',renewals:['BIR-201']}},
  rehearsal:{path:'/dispatch',result:{stockroom:'Rehearsal',dispatch_units:7}},
  dispatch:{path:'/dispatch',result:{stockroom:'Dispatch',dispatch_units:29}},
  lifecycleA:{path:'/dispatch',result:{stockroom:'Lifecycle A',dispatch_units:3}},
  lifecycleB:{path:'/dispatch',result:{stockroom:'Lifecycle B',dispatch_units:8}},
};
const receiverLedger={
  alder:{path:'/renewals',account:'Alder',entries:[['ALD-101','due'],['ALD-104','due'],['ALD-109','closed']]},
  birch:{path:'/renewals',account:'Birch',entries:[['BIR-201','due'],['BIR-202','closed']]},
  rehearsal:{path:'/dispatch',stockroom:'Rehearsal',entries:[2,5]},
  dispatch:{path:'/dispatch',stockroom:'Dispatch',entries:[11,13,5]},
  lifecycleA:{path:'/dispatch',stockroom:'Lifecycle A',entries:[1,2]},
  lifecycleB:{path:'/dispatch',stockroom:'Lifecycle B',entries:[3,5]},
};
const receiverPayload=(record)=>record.path==='/renewals'
  ? {account:record.account,renewals:record.entries.filter(([,state])=>state==='due').map(([number])=>number)}
  : {stockroom:record.stockroom,dispatch_units:record.entries.reduce((sum,units)=>sum+units,0)};
report.expectedBusinessLedger=business;
const keys=new Map(Object.keys(business).map(label=>[label,randomBytes(20).toString('hex')]));
const receiver=createServer((req,res)=>{
  const send=(status,payload)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(payload));
  if(req.url==='/ready'&&req.method==='GET')return send(200,{ok:true});
  const label=[...keys].find(([,value])=>req.headers['x-demo-account']===value)?.[0];
  const match=receiverLedger[label];
  if(req.method==='GET'&&match?.path===req.url){
    const result=receiverPayload(match);
    report.receipts.push({route:req.url,account:label,result});
    return send(200,result);
  }
  report.receipts.push({route:req.url,account:null,status:403});
  return send(403,{code:'fixture_account_unrecognized'});
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
const provider='http://127.0.0.1:'+receiver.address().port;
const sessionSecrets=[readFileSync('bootstrap-token','utf8')];
const sanitized=value=>[...keys.values(),...sessionSecrets,provider,base.origin].reduce((s,entry)=>s.replaceAll(entry,'[redacted]'),String(value));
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
async function member(name){
  const user=await body('POST','/v1/identity/users',admin,{email:name+'@example.test',display_name:name,role:'member',invite:{}},201);
  sessionSecrets.push(user.invite.plaintext_token);
  const {api_key}=await body('POST','/v1/identity/invites/redeem',null,{token:user.invite.plaintext_token});
  sessionSecrets.push(api_key);
  const actual=await body('GET','/v1/identity/whoami',api_key);
  assert.equal(actual.id,user.id);
  assert.equal(actual.role_name,'member');
  return api_key;
}
function add(credential,scope,environment,handle,label){
  const res=spawnSync(process.env.QA_VAULT_BUSINESS_CLI,['vault','add',handle,'--scope',scope,'--env',environment,'--json'],{
    env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:credential,NO_COLOR:'1'},
    input:keys.get(label)+'\n',encoding:'utf8',timeout:12000,
  });
  assert.equal(res.status,0,'signed CLI vault add '+scope+' '+environment);
  const value=JSON.parse(res.stdout);
  assert.deepEqual([value.name,value.scope,value.environment],[handle,scope,environment]);
  return {id:value.id,name:value.name,scope:value.scope,environment:value.environment,version:value.version};
}
function vaultCli(args,input=''){
  return spawnSync(process.env.QA_VAULT_BUSINESS_CLI,args,{env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:admin,NO_COLOR:'1'},input,encoding:'utf8',timeout:12000});
}
async function goal(id,expected,run){
  const receipt={status:'blocked',expected};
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
  const alder=await member('alder');
  const birch=await member('birch');
  await body('PUT','/v1/settings/egress.mode',admin,{value:'permissive'});
  for(let i=0;i<25;i++){
    if((await body('GET','/v1/settings/egress.mode')).value==='permissive')break;
    await delay(500);
  }
  const connectors={};
  for(const env of ['dev','prod']){
    connectors[env]=await body('POST','/v1/connectors',admin,{slug:'qa-stockroom',name:'Synthetic business read',
      driver:'http',auth_type:'none',environment:env,base_url:provider,
      config:{probe_endpoint:{method:'GET',path:'/ready',expected_status:[200,200]}}},201);
  }
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??'/usr/bin/chromium'});
  page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(admin);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav=page.getByTestId('nav-workflows').filter({visible:true});
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible())await skip.click();
  async function create(slug,path,handle){
    return body('POST','/v1/workflows',admin,{name:slug,slug:slug.toLowerCase().replaceAll(' ','-'),steps:[{
      id:'read',kind:'request',connector_id:connectors.dev.id,path,method:'GET',
      headers:{'x-demo-account':handle},boundary:{variables:{},max_body_bytes:0,max_calls:1},
    }]},201);
  }
  async function approve(workflow,env,maxRuns=4){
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
  async function run(workflow,actor,env,label){
    const from=report.receipts.length;
    const start=await api('POST','/v1/executions',actor,{source:'saved',workflow_id:workflow.id,input:{}},null,env);
    if(!start.data?.execution_id)return {admission:start.status,code:start.data?.code,receiver:report.receipts.slice(from)};
    const resource='/v1/executions/'+start.data.execution_id;
    for(let i=0;i<55;i++){
      const actual=await body('GET',resource,admin);
      if(['succeeded','failed','aborted','cancelled'].includes(actual.status)){
        const steps=(await body('GET',resource+'/steps',admin)).items;
        const step=steps.find(item=>item.step_key==='read');
        return {admission:start.status,status:actual.status,version:actual.workflow_version_id,executionId:start.data.execution_id,
          expectedEnvironment:env,step:{status:step?.status,output:step?.output_preview,error:step?.error?.code??null},
          label,receiver:report.receipts.slice(from)};
      }
      await delay(400);
    }
    throw Error('execution did not settle');
  }
  async function screenshot(actual,name){
    if(!actual.executionId)return;
    await page.goto(base.origin+'/cockpit/runs/'+actual.executionId);
    await page.getByTestId('run-detail-body').waitFor();
    await page.screenshot({path:output+'/'+name+'.png',mask:[page.getByText(/@example\.test/).filter({visible:true}),...([...keys.values(),...sessionSecrets].map(secret=>page.getByText(secret,{exact:false}).filter({visible:true})))]});
  }
  function verify(workflow,actual,label){
    assert.equal(actual.status,'succeeded',JSON.stringify({status:actual.status,error:actual.step?.error,code:actual.code}));
    assert.equal(actual.version,workflow.current_version_id);
    assert.deepEqual(actual.step.output,business[label].result);
    const observed=actual.receiver;
    assert.deepEqual(observed,[{route:business[label].path,account:label,result:business[label].result}]);
  }
  await goal('vault-own-crm-renewal-list','Each manager gets their own assigned renewal list when manually running the same approved workflow.',async receipt=>{
    receipt.metadata=[add(alder,'person','dev','crm-demo','alder'),add(birch,'person','dev','crm-demo','birch')];
    const workflow=await create('Renewals review','/renewals','${secret.me.crm-demo}');
    await approve(workflow,'dev');
    receipt.alder=await run(workflow,alder,'dev','alder');
    receipt.birch=await run(workflow,birch,'dev','birch');
    await screenshot(receipt.alder,'personal-renewals');
    verify(workflow,receipt.alder,'alder');
    verify(workflow,receipt.birch,'birch');
    assert.deepEqual(report.receipts.filter(item=>item.route==='/renewals').map(item=>item.account),['alder','birch']);
  });
  await goal('vault-workspace-stockroom-dispatch-totals','The same workspace handle resolves in each approved environment and yields the correct distinct dispatch total.',async receipt=>{
    receipt.metadata=[add(admin,'workspace','dev','stockroom-demo','rehearsal'),add(admin,'workspace','prod','stockroom-demo','dispatch')];
    const workflow=await create('Dispatch totals','/dispatch','${secret.stockroom-demo}');
    await approve(workflow,'dev');
    await approve(workflow,'prod');
    receipt.dev=await run(workflow,alder,'dev','rehearsal');
    receipt.prod=await run(workflow,alder,'prod','dispatch');
    await screenshot(receipt.prod,'production-dispatch');
    verify(workflow,receipt.dev,'rehearsal');
    verify(workflow,receipt.prod,'dispatch');
    assert.deepEqual(report.receipts.filter(item=>item.route==='/dispatch').map(item=>item.account),['rehearsal','dispatch']);
  });
  await goal('vault-secret-create-approve-and-read-named-handle','An administrator adds one named workspace secret, approves its named reference, and the run uses its value without exposing it.',async receipt=>{
    receipt.metadata=add(admin,'workspace','dev','lifecycle-token','lifecycleA');
    assert.equal(JSON.stringify(receipt.metadata).includes(keys.get('lifecycleA')),false);
    const workflow=await create('Lifecycle token dispatch','/dispatch','${secret.lifecycle-token}');
    receipt.authority=await approve(workflow,'dev',6);
    receipt.initial=await run(workflow,alder,'dev','lifecycleA');
    verify(workflow,receipt.initial,'lifecycleA');
    receipt.workflow=workflow.id;
    receipt.secret_id=receipt.metadata.id;
  });
  const lifecycle=report.goals['vault-secret-create-approve-and-read-named-handle'];
  await goal('vault-secret-empty-replacement-keeps-version','An empty replacement is rejected before mutation and leaves the secret version unchanged.',async receipt=>{
    const before=JSON.parse(vaultCli(['vault','show',lifecycle.secret_id,'--json']).stdout);
    const attempted=vaultCli(['vault','rotate',lifecycle.secret_id],'\n');
    assert.notEqual(attempted.status,0); assert.match(attempted.stderr,/value is empty/i);
    const after=JSON.parse(vaultCli(['vault','show',lifecycle.secret_id,'--json']).stdout);
    assert.equal(after.version,before.version);
    assert.equal(after.id,before.id);
    const offset=report.receipts.length;
    const workflow=await body('GET','/v1/workflows/'+lifecycle.workflow,admin);
    const proof=await run(workflow,alder,'dev','lifecycleA');
    assert.equal(proof.status,'succeeded');
    assert.deepEqual(proof.step.output,business.lifecycleA.result);
    assert.deepEqual(report.receipts.slice(offset),[{route:'/dispatch',account:'lifecycleA',result:business.lifecycleA.result}]);
    receipt.actual={version_before:before.version,version_after:after.version,exit_code:attempted.status,error:'value is empty',
      unchanged_handle:after.id===before.id,receiver_request_count:report.receipts.length-offset,approved_readback:proof};
  });
  await goal('vault-secret-rotation-uses-next-approved-value','Replacing a value keeps the named approved reference and the next run reaches only the replacement synthetic receiver.',async receipt=>{
    const rotated=vaultCli(['vault','rotate',lifecycle.secret_id],keys.get('lifecycleB')+'\n'); assert.equal(rotated.status,0,rotated.stderr);
    const workflow=(await api('GET','/v1/workflows/'+lifecycle.workflow,admin)).data;
    receipt.after_rotation=await run(workflow,alder,'dev','lifecycleB'); verify(workflow,receipt.after_rotation,'lifecycleB');
    receipt.version=JSON.parse(vaultCli(['vault','show',lifecycle.secret_id,'--json']).stdout).version; assert.equal(receipt.version,2);
  });
  await goal('vault-secret-deletion-stops-dependent-run','Deleting the named secret stops its dependent approved run before a new receiver request.',async receipt=>{
    const deleted=vaultCli(['vault','rm',lifecycle.secret_id]); assert.equal(deleted.status,0,deleted.stderr);
    const before=report.receipts.length; const workflow=(await api('GET','/v1/workflows/'+lifecycle.workflow,admin)).data;
    receipt.missing=await run(workflow,alder,'dev','lifecycleB');
    assert.notEqual(receipt.missing.status,'succeeded'); assert.equal(receipt.missing.code??receipt.missing.step?.error,'placeholder_unresolved'); assert.equal(report.receipts.length,before);
    receipt.actual={status:receipt.missing.status??'not-started',error:receipt.missing.code??receipt.missing.step?.error,receiver_requests_after_delete:report.receipts.length-before};
    await screenshot(receipt.missing,'deleted-handle-diagnostic');
  });
  await goal('vault-secret-readd-recovers-normal-configuration','Re-adding the same handle restores the documented configuration and the original approved reference can run again.',async receipt=>{
    receipt.metadata=add(admin,'workspace','dev','lifecycle-token','lifecycleB');
    const workflow=(await api('GET','/v1/workflows/'+lifecycle.workflow,admin)).data; receipt.recovered=await run(workflow,alder,'dev','lifecycleB');
    verify(workflow,receipt.recovered,'lifecycleB');
    await screenshot(receipt.recovered,'restored-handle-run');
  });
}catch(error){
  report.diagnostic=sanitized(error.message).slice(0,1000);
  process.exitCode=1;
}finally{
  save();
  await browser?.close();
  receiver.closeAllConnections();
  await new Promise(resolve=>receiver.close(resolve));
}
