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

  async function cockpitGet(session,path){
    return session.evaluate(async path=>{
      const res=await fetch(path);
      return {status:res.status,data:await res.json()};
    },path);
  }
  await goal('next-vault-personal-secret-other-member-denied','Only the owner can see and use a personal item; the peer cannot resolve the handle or reach the receiver.',async receipt=>{
    const item=add(alder,'person','dev','private-token','privacy');
    const itemPath='/v1/vault/'+item.id;
    const ownerPage=await login(alder);
    const peerPage=await login(birch);
    const ownerRead=await cockpitGet(ownerPage,itemPath);
    const peerList=await cockpitGet(peerPage,'/v1/vault?environment=dev');
    const peerHasItem=(peerList.data.items??[]).some(candidate=>candidate.id===item.id);
    receipt.metadata={ownerStatus:ownerRead.status,ownerIdMatches:ownerRead.data.id===item.id,
      peerListStatus:peerList.status,peerListShape:Array.isArray(peerList.data.items),peerHasItem};
    const workflow=await create('Private account lookup','/privacy','${secret.me.private-token}');
    await approve(workflow,'dev');
    const ownerRun=await run(workflow,alder,'dev','privacy');
    const peerRun=await run(workflow,birch,'dev','privacy');
    receipt.executions={owner:ownerRun,peer:peerRun};
    assert.equal(ownerRead.status,200);
    assert.equal(ownerRead.data.id,item.id);
    assert.equal(peerList.status,200);
    assert.ok(Array.isArray(peerList.data.items));
    assert.equal(peerHasItem,false);
    verify(workflow,ownerRun,'privacy');
    assert.equal(peerRun.status,'failed');
    assert.equal(peerRun.step.error,'placeholder_unresolved');
    assert.deepEqual(peerRun.receiver,[]);
  });
  await goal('vault-workspace-reveal-role-change','An authorized reveal is audited and a demoted admin retains metadata access while losing reveal permission.',async receipt=>{
    const item=add(admin,'workspace','dev','workspace-reveal','privacy');
    const actor=await body('POST','/v1/identity/users',admin,{email:'reveal-operator@example.test',display_name:'Reveal operator',role:'admin',invite:{}},201);
    sessionSecrets.push(actor.invite.plaintext_token);
    const {api_key:key}=await body('POST','/v1/identity/invites/redeem',null,{token:actor.invite.plaintext_token});
    sessionSecrets.push(key);
    const path='/v1/vault/'+item.id;
    const revealed=await api('POST',path+'/reveal',key,{},null);
    const revealMatches=JSON.stringify(revealed.data).includes(keys.get('privacy'));
    const change=await api('PATCH','/v1/identity/users/'+actor.id,admin,{role:'member'},null);
    const role=(await body('GET','/v1/identity/whoami',key)).role_name;
    const fresh=await login(key);
    const metadata=await cockpitGet(fresh,path);
    const denied=await api('POST',path+'/reveal',key,{},null);
    const audit=(await body('GET','/v1/audit-log?resource_id='+item.id+'&limit=50')).items;
    const revealEvents=audit.filter(event=>event.resource_id===item.id&&/reveal/.test(event.action));
    receipt.actual={itemId:item.id,revealStatus:revealed.status,revealMatches,changeStatus:change.status,role,
      metadataStatus:metadata.status,metadataMatches:metadata.data.id===item.id,deniedStatus:denied.status,
      revealEvents:revealEvents.map(event=>({id:event.id,action:event.action,actorMatches:event.actor_id===actor.id}))};
    assert.equal(revealed.status,200);
    assert.ok(revealMatches);
    assert.equal(change.status,200);
    assert.equal(role,'member');
    assert.equal(metadata.data.id,item.id);
    assert.equal(denied.status,403);
    assert.ok(revealEvents.some(event=>event.actor_id===actor.id));
  });
  await goal('vault-redact-execution-and-audit-records','An approved connector receives the value; reopened execution output masks the echo and audit/runtime records omit the value.',async receipt=>{
    const item=add(admin,'workspace','dev','redact-token','redaction');
    const workflow=await create('Redaction control','/redaction','${secret.redact-token}');
    await approve(workflow,'dev');
    const result=await run(workflow,alder,'dev','redaction');
    const path='/v1/executions/'+result.executionId;
    const reopened=await body('GET',path+'/steps');
    const audit=(await body('GET','/v1/audit-log?resource_id='+item.id+'&limit=50')).items;
    const unredacted=keys.get('redaction');
    const runtime=readFileSync('engine.private.log','utf8');
    const includesValue=record=>JSON.stringify(record).includes(unredacted);
    const observed={status:result.status,receiver:result.receiver,stepMask:reopened.items.find(item=>item.step_key==='read')?.output_preview?.echo==='***redacted***',
      stepContainsSecret:includesValue(reopened),auditContainsSecret:includesValue(audit),runtimeContainsSecret:runtime.includes(unredacted),
      auditActions:audit.map(event=>event.action),executionId:result.executionId,itemId:item.id};
    receipt.actual=observed;
    await screenshot(result,'redacted-execution');
    assert.equal(result.status,'succeeded');
    assert.equal(result.receiver[0]?.account,'redaction');
    assert.ok(observed.stepMask);
    assert.ok(!observed.stepContainsSecret&&!observed.auditContainsSecret&&!observed.runtimeContainsSecret);
    assert.ok(observed.auditActions.some(action=>/use/.test(action)));
  });
  await goal('vault-hold-secret-until-approved','An unapproved run sends no request and approval enables exactly one authenticated request.',async receipt=>{
    add(admin,'workspace','dev','hold-token','approval');
    const workflow=await create('Approval control','/approval','${secret.hold-token}');
    const before=await run(workflow,alder,'dev','approval');
    receipt.before=before;
    receipt.authority=await approve(workflow,'dev');
    const after=await run(workflow,alder,'dev','approval');
    receipt.after=after;
    assert.deepEqual(before.receiver,[]);
    assert.ok(before.admission>=400||['failed','aborted','cancelled'].includes(before.status));
    verify(workflow,after,'approval');
  });
}catch(error){
  report.setup_error=sanitized(error.message);
  process.exitCode=1;
}finally{
  await browser?.close();
  await new Promise(resolve=>receiver.close(resolve));
  save();
}
