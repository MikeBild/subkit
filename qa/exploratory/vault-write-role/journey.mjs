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
  approval:{path:'/approval',result:{stockroom:'Approval control',dispatch_units:1}},
  privacy:{path:'/privacy',result:{stockroom:'Privacy control',dispatch_units:1}},
  redaction:{path:'/redaction',result:{stockroom:'Redaction control',dispatch_units:1}},
};
const receiverLedger={
  approval:{path:'/approval',stockroom:'Approval control',entries:[1]},
  privacy:{path:'/privacy',stockroom:'Privacy control',entries:[1]},
  redaction:{path:'/redaction',stockroom:'Redaction control',entries:[1]},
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
    return send(200,label==='redaction'?{...result,echo:req.headers['x-demo-account']}:result);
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
  const alder=await member('alder');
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
  async function run(workflow,actor,env,label,source='saved'){
    const from=report.receipts.length;
    const start=await api('POST','/v1/executions',actor,{source,workflow_id:workflow.id,input:{}},null,env);
    if(!start.data?.execution_id)return {admission:start.status,code:start.data?.code,receiver:report.receipts.slice(from)};
    const resource='/v1/executions/'+start.data.execution_id;
    for(let i=0;i<55;i++){
      const actual=await body('GET',resource,admin);
      if(['succeeded','failed','aborted','cancelled'].includes(actual.status)){
        const steps=(await body('GET',resource+'/steps',admin)).items;
        const step=steps.find(item=>item.step_key==='read');
        return {admission:start.status,status:actual.status,version:actual.workflow_version_id,executionId:start.data.execution_id,
          expectedEnvironment:env,step:{status:step?.status,output:step?.output_preview===undefined?undefined:JSON.parse(sanitized(JSON.stringify(step.output_preview))),error:step?.error?.code??null},
          label,receiver:report.receipts.slice(from)};
      }
      await delay(400);
    }
    throw Error('execution did not settle');
  }
  function verify(workflow,actual,label){
    assert.equal(actual.status,'succeeded',JSON.stringify({status:actual.status,error:actual.step?.error,code:actual.code}));
    assert.equal(actual.version,workflow.current_version_id);
    assert.deepEqual(actual.step.output,business[label].result);
    const observed=actual.receiver;
    assert.deepEqual(observed,[{route:business[label].path,account:label,result:business[label].result}]);
  }


  await goal('vault-member-cannot-replace-workspace-secret','A member cannot replace a workspace secret; the existing approved workflow still uses the original value, and the member can rotate a personal secret.',async receipt=>{
    function rotate(actor,id,label){
      const result=spawnSync(process.env.QA_VAULT_BUSINESS_CLI,['vault','rotate',id],{
        env:{PATH:process.env.PATH,HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:actor,NO_COLOR:'1'},
        input:keys.get(label)+'\n',encoding:'utf8',timeout:12000,
      });
      return {exit:result.status,diagnostic:sanitized(result.stderr).slice(0,500)};
    }
    const shared=add(admin,'workspace','dev','shared-role-control','approval');
    const personal=add(alder,'person','dev','personal-role-control','privacy');
    const workflow=await create('Workspace write role control','/approval','${secret.shared-role-control}');
    await approve(workflow,'dev');
    const denied=rotate(alder,shared.id,'redaction');
    const fresh=await login(admin);
    const metadata=await fresh.evaluate(async id=>{
      const response=await fetch('/v1/vault/'+id);
      const item=await response.json();
      return {http:response.status,id:item.id,version:item.version};
    },shared.id);
    const continued=await run(workflow,alder,'dev','approval');
    const allowed=rotate(alder,personal.id,'redaction');
    const read=await body('GET','/v1/vault/'+personal.id,alder);
    receipt.actual={denied,metadata,originalVersion:shared.version,continued,allowed,personalBefore:personal.version,personalAfter:read.version};
    assert.ok(Number.isInteger(denied.exit) && denied.exit!==0);
    assert.match(denied.diagnostic,/403|permission|forbidden/i);
    assert.deepEqual(metadata,{http:200,id:shared.id,version:shared.version});
    verify(workflow,continued,'approval');
    assert.equal(allowed.exit,0);
    assert.equal(read.version,personal.version+1);
  });
}catch(error){
  report.setup_error=sanitized(error.message);
  process.exitCode=1;
}finally{
  await browser?.close();
  await new Promise(resolve=>receiver.close(resolve));
  save();
}
