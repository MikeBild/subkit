import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const output=process.env.QA_APP_OUTPUT;
const report={fixture:'Local ES256 issuer and synthetic order receiver',cases:{},http:[],receipts:[]};
const save=()=>writeFileSync(output+'/observations.json',JSON.stringify(report,null,2)+'\n');
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
const jwk={...publicKey.export({format:'jwk'}),kid:'qa-app',alg:'ES256',use:'sig'};
let origin;
const apps={A:{id:'cedar-dispatch',workflow:randomUUID(),bucket:'cedar-baseline',limit:9},
  B:{id:'cedar-dispatch-preview',workflow:randomUUID(),bucket:'cedar-preview',limit:12}};
const receiver=createServer((req,res)=>{
  const send=(status,payload)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(payload));
  const url=new URL(req.url,origin);
  if(req.method==='GET'&&url.pathname==='/status') return send(200,{ok:true});
  if(req.method==='GET'&&url.pathname.endsWith('/jwks')) return send(200,{keys:[jwk]});
  const match=/^\/orders\/(cedar-dispatch(?:-preview)?)\/(baseline|updated|preview)$/.exec(url.pathname);
  if(req.method==='GET'&&match){
    const receipt={app:match[1],policy:match[2],unit:url.searchParams.get('unit'),at:new Date().toISOString()};
    report.receipts.push(receipt);
    save();
    return send(200,receipt);
  }
  return send(404,{code:'unknown_fixture_path'});
});
await new Promise(resolve=>receiver.listen(0,'127.0.0.1',resolve));
origin='http://127.0.0.1:'+receiver.address().port;
function mint(app){
  const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat=Math.floor(Date.now()/1000);
  const payload=b64({alg:'ES256',kid:'qa-app'})+'.'+b64({
    iss:origin+'/'+app.id,aud:app.id,sub:randomUUID(),iat,exp:iat+1800,tier:'member',
  });
  return payload+'.'+sign('sha256',Buffer.from(payload),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
let admin;
async function call(method,path,body,key=admin,expected=200){
  const response=await fetch(new URL(path,base),{
    method,headers:{'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000),
  });
  const data=await response.json().catch(()=>null);
  if(method!=='GET'||response.status!==expected) report.http.push({method,path,status:response.status,code:data?.code??null});
  if(expected!==null) assert.equal(response.status,expected,method+' '+path+' '+(data?.code??''));
  return {status:response.status,data};
}
const api=async(...args)=>(await call(...args)).data;
function cli(...args){
  const res=spawnSync(process.env.QA_APP_CLI,args,{encoding:'utf8',timeout:20000,env:{
    PATH:process.env.PATH,HOME:process.cwd()+'/home',SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:admin,NO_COLOR:'1',
  }});
  assert.equal(res.status,0,'CLI '+args.join(' ')+' '+res.stderr.replaceAll(admin,'[redacted]').replaceAll(base.origin,'[engine]').slice(0,300));
  return res.stdout;
}
const cliJson=(...args)=>JSON.parse(cli(...args));
const setting=async(name,value)=> (await api(value===undefined?'GET':'PUT','/v1/settings/'+name,value===undefined?undefined:{value})).value;
async function waitSettings(providers,products){
  const expectedProviders=providers.map(row=>row.id).sort();
  const expectedProducts=Object.keys(products).sort();
  for(let attempt=0;attempt<45;attempt++){
    const observedProviders=await setting('auth.providers');
    const observedProducts=await setting('products');
    if(JSON.stringify(observedProviders.map(row=>row.id).sort())===JSON.stringify(expectedProviders) &&
      JSON.stringify(Object.keys(observedProducts).sort())===JSON.stringify(expectedProducts) &&
      expectedProducts.every(id=>observedProducts[id].budget_bucket===products[id].budget_bucket)) {
      return {providers:observedProviders,products:observedProducts};
    }
    await delay(500);
  }
  throw Error('Runtime configuration did not converge to the exact app set');
}
const workflowPath=app=>'/v1/workflows/'+app.workflow;
const productDefinition=app=>({assistant_workflow_id:app.workflow,execution_environment:'dev',budget_bucket:app.bucket});
const providerDefinition=app=>({protocol:'oidc_bearer',id:app.id,label:app.id,issuer_url:origin+'/'+app.id,
  jwks_uri:origin+'/'+app.id+'/jwks',audience:app.id,algorithms:['ES256'],
  required_claims:[{path:'tier',equals:'member'}],product_id:app.id,tenant_slug:'synthetic-app-lifecycle',reject_anonymous:true});
function ledger(){
  const sql="BEGIN READ ONLY; SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT product_id,bucket,unit_key,state,metered,billable FROM caller_budget_units WHERE product_id IN ('cedar-dispatch','cedar-dispatch-preview') ORDER BY product_id,unit_key) t; ROLLBACK;";
  const res=spawnSync('docker',['exec','-i',process.env.QA_APP_POSTGRES,'psql','-XqAt','-U','subkit','-d','subkit','-v','ON_ERROR_STOP=1'],
    {input:sql,encoding:'utf8',timeout:10000});
  assert.equal(res.status,0,'fixture read-only business ledger query');
  return JSON.parse(res.stdout.trim());
}
async function launch(app,unit){
  return call('POST','/v1/executions',{workflow_id:app.workflow,async:true,idempotency_key:unit,input:{unit}},app.token,null);
}
async function run(app,unit,policy){
  const admission=await launch(app,unit);
  assert.ok([200,201,202].includes(admission.status),'Launch: '+admission.status+' '+admission.data?.code);
  const id=admission.data.execution_id??admission.data.id;
  assert.match(id,/^[a-f0-9-]{36}$/);
  for(let attempt=0;attempt<55;attempt++){
    const row=await api('GET','/v1/executions/'+id,undefined,app.token);
    if(row.status==='succeeded'){
      const result=await api('GET','/v1/executions/'+id+'/result',undefined,app.token);
      assert.ok(JSON.stringify(result).includes(policy));
      assert.deepEqual(report.receipts.filter(receipt=>receipt.unit===unit).map(({app,policy})=>({app,policy})),[{app:app.id,policy}]);
      return {id,http:admission.status,status:row.status,version:row.workflow_version_id,policy};
    }
    assert.ok(!['failed','aborted','timed_out','cancelled'].includes(row.status),'Execution ended '+row.status);
    await delay(450);
  }
  throw new Error('Execution timed out');
}
let browser,page;
const shot=name=>page.screenshot({path:output+'/'+name+'.png',mask:[page.locator('input[name=api_key]'),
  page.getByText(/@example\.test/).filter({visible:true})]});
try {
  const boot=await api('POST','/v1/bootstrap/complete',{token:readFileSync('bootstrap-token','utf8'),
    admin_email:'operator@example.test',tenant_name:'Synthetic app lifecycle',llm_provider:'mock',llm_api_key:'mock'},null);
  admin=(await api('POST','/v1/identity/api-keys',{owner_kind:'user',owner_id:boot.user_id,
    name:'Synthetic lifecycle operator',expires_at:new Date(Date.now()+3600000).toISOString()},boot.api_key,201)).plaintext_key;
  await setting('egress.mode','permissive');
  const priorProviders=await setting('auth.providers');
  const priorProducts=await setting('products');
  const previousProviders=[...priorProviders,providerDefinition(apps.B)];
  const previousProducts={...priorProducts,[apps.B.id]:productDefinition(apps.B)};
  await setting('auth.providers',previousProviders);
  await setting('products',previousProducts);
  const {providers:installedProviders,products:installedProducts}=await waitSettings(previousProviders,previousProducts);
  const rolloutProviders=[...installedProviders,providerDefinition(apps.A)];
  const rolloutProducts={...installedProducts,[apps.A.id]:productDefinition(apps.A)};
  await setting('auth.providers',rolloutProviders);
  await setting('products',rolloutProducts);
  const {products:productReadback}=await waitSettings(rolloutProviders,rolloutProducts);
  report.productBuckets=Object.fromEntries(Object.values(apps).map(app=>[app.id,productReadback[app.id]?.budget_bucket]));
  for(const app of Object.values(apps)) assert.equal(productReadback[app.id]?.budget_bucket,app.bucket);
  const connector=await api('POST','/v1/connectors',{slug:'cedar-orders',name:'Synthetic order receiver',driver:'http',
    base_url:origin,environment:'dev',auth_type:'none',config:{probe_endpoint:{method:'GET',path:'/status',expected_status:[200,200]}}},admin,201);
  const definition=(app,policy)=>({
    name:app.id,slug:app.id,product_id:app.id,required_caller_kind:'user',execution_privacy:'sensitive',
    input_schema:{type:'object',required:['unit'],properties:{unit:{type:'string'}}},
    execution_guards:{caller_daily_limit:{bucket:app.bucket,limit:app.limit,tz:'Etc/UTC',unit:'unit',
      billable_steps:['order'],max_metered:1,commit_when:'true'},input_bytes:{unit:40}},
    steps:[{id:'order',kind:'request',method:'GET',connector_id:connector.id,path:'/orders/'+app.id+'/'+policy,
      query:{unit:'${input.unit}'}},{id:'result',kind:'transform',language:'javascript',expression:'return {policy:'+JSON.stringify(policy)+'};'}],
  });
  const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??'/usr/bin/chromium'});
  page=await browser.newPage({locale:'en-US',viewport:{width:1420,height:960}});
  page.setDefaultTimeout(10000);
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const login=page.locator('input[name=api_key]');
  await login.fill(admin);
  await login.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  const nav=page.getByTestId('nav-workflows').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.first().waitFor();
  const csrf=await page.evaluate(async()=>(await(await fetch('/v1/cockpit/bootstrap')).json()).csrf_token);
  async function grant(app,version){
    const path=workflowPath(app);
    const preview=await api('GET',path+'/versions/'+version+'/authority-preview?environment=dev');
    const approved=await page.evaluate(async({path,csrf,body})=>{
      const res=await fetch(path,{method:'POST',headers:{'x-subkit-csrf':csrf,'content-type':'application/json'},
        body:JSON.stringify(body)});
      const data=await res.json();
      return {status:res.status,id:data.id,code:data.code??null};
    },{path:path+'/execution-authorities',csrf,body:{
      workflow_version_id:version,execution_environment:'dev',expected_manifest_digest:preview.digest,
      valid_from:preview.suggested_bounds.valid_from,valid_until:new Date(Date.now()+1500000).toISOString(),max_runs:15,start_run:false,
    }});
    report.http.push({surface:'human-cockpit-session',method:'POST',path:path+'/execution-authorities',...approved});
    assert.equal(approved.status,201,'grant '+approved.code);
    assert.ok(approved.id);
    return approved.id;
  }
  for(const [app,policy] of [[apps.A,'baseline'],[apps.B,'preview']]){
    app.token=mint(app);
    const created=await api('POST','/v1/workflows',{id:app.workflow,...definition(app,policy)},admin,201);
    app.v1=created.current_version_id;
    app.authority=await grant(app,app.v1);
  }
  const aBaseline=await run(apps.A,'cedar-initial','baseline');
  const bBaseline=await run(apps.B,'preview-initial','preview');
  report.cases.inspect={status:'inconclusive',initial:{aBaseline,bBaseline},apps:[]};
  try {
    const list=cli('apps','list');
    const listed=await api('GET','/v1/apps');
    assert.deepEqual(cliJson('apps','list','--json'),listed.items);
    const baselineLedger=ledger();
    const observedUsers=[];
    for(const app of [apps.A,apps.B]){
      const {app_users:appUsers,...show}=cliJson('apps','show',app.id,'--json');
      const humanShow=cli('apps','show',app.id).replaceAll(origin,'[loopback]');
      const detail=await api('GET','/v1/apps/'+app.id);
      const users=cliJson('users','list','--app',app.id,'--json');
      const budgetResponse=await call('GET','/v1/budget',undefined,app.token,null);
      const budget=budgetResponse.data;
      const rows=baselineLedger.filter(row=>row.product_id===app.id);
      report.cases.inspect.apps.push({id:app.id,cli:{show:{...show,sign_in:undefined},text:humanShow,
        user_count:Array.isArray(users)?users.length:users.items?.length??users.users?.length},
        http:{id:detail.id,ready:detail.ready,checks:detail.checks,users:detail.users,workflows:detail.workflows,budget:detail.budget_today},
        app_budget:{http:budgetResponse.status,code:budget?.code,usedToday:budget?.usedToday,dailyLimit:budget?.dailyLimit},ledger:rows});
      save();
      assert.deepEqual(show,detail);
      assert.deepEqual(appUsers.map(({id})=>id),users.map(({id})=>id));
      observedUsers.push(users[0]?.id);
      assert.deepEqual(detail.workflows.map(({id})=>id),[app.workflow]);
      assert.equal(detail.users.count,1);
      assert.equal(Array.isArray(users)?users.length:users.items?.length??users.users?.length,1);
      assert.equal(budgetResponse.status,200,'App budget HTTP for '+app.id);
      assert.deepEqual([detail.budget_today.consumed,detail.budget_today.reserved,budget.usedToday,budget.dailyLimit],[1,0,1,app.limit]);
      assert.deepEqual(rows.map(row=>row.bucket),[app.bucket]);
      assert.equal(detail.ready,true);
      assert.equal(detail.checks.filter(check=>check.ok).length,6);
      assert.ok(list.includes(app.id) && listed.items.some(row=>row.id===app.id));
    }
    assert.notEqual(observedUsers[0],observedUsers[1]);
    report.cases.inspect.distinctCallerIds=true;
    report.cases.inspect.cliList=list;
    report.cases.inspect.status='passed';
  } catch(error){
    report.cases.inspect.diagnostic=error.message.split('\n')[0];
    process.exitCode=1;
  }
  save();
  const initialCallerIds=cliJson('users','list','--app',apps.A.id,'--json').map(({id})=>id);
  const updated=await api('PUT',workflowPath(apps.A),definition(apps.A,'updated'));
  const current=updated.current_version_id;
  const authority=await grant(apps.A,current);
  const before=await run(apps.A,'cedar-updated','updated');
  assert.equal(before.version,current);
  report.cases.rollback={status:'inconclusive',before};
  await page.goto(base.origin+'/cockpit/workflows/'+apps.A.workflow);
  const overview=page.getByTestId('workflow-overview');
  await overview.waitFor();
  report.cases.rollback.visibleTabs=await page.getByRole('tab').allTextContents();
  const approvals=page.getByTestId('workflow-section-approvals');
  await approvals.getByRole('button',{name:'Approvals',exact:true}).click();
  await shot('approvals-in-overview');
  const active=page.getByTestId('authority-current');
  await active.waitFor();
  await page.getByTestId('authority-current-revoke').click();
  const confirm=page.getByTestId('authority-revoke-confirm');
  await confirm.waitFor();
  await shot('revoke-current-app-approval');
  const [revoked]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===workflowPath(apps.A)+'/execution-authorities/'+authority+'/revoke'),
    confirm.click(),
  ]);
  report.cases.rollback.revocation={http:revoked.status(),approvesVersion:current};
  assert.ok(revoked.ok());
  const health=await api('GET','/v1/apps/'+apps.A.id);
  report.cases.rollback.readinessAfterRevoke={ready:health.ready,failed:health.checks.filter(check=>!check.ok).map(check=>check.key)};
  const beforeRefusal=report.receipts.length;
  const refused=await launch(apps.A,'cedar-after-revoke');
  report.cases.rollback.revocationRefusal={http:refused.status,code:refused.data?.code??null};
  assert.equal(refused.status,403);
  assert.equal(health.ready,false);
  assert.ok(report.cases.rollback.readinessAfterRevoke.failed.includes('execution_authority'));
  assert.equal(report.receipts.length,beforeRefusal);
  report.cases.rollback.unrelatedDuringRevoke=await run(apps.B,'preview-during-revoke','preview');
  save();
  await setting('auth.providers',installedProviders);
  await setting('products',installedProducts);
  const rollbackSettings=await waitSettings(installedProviders,installedProducts);
  assert.deepEqual(rollbackSettings.providers,installedProviders);
  assert.deepEqual(rollbackSettings.products,installedProducts);
  report.cases.rollback.restoredPriorSettings=true;
  const disabled=await call('GET','/v1/budget',undefined,apps.A.token,null);
  report.cases.rollback.providerRemoved={http:disabled.status,code:disabled.data?.code??null};
  assert.equal(disabled.status,401);
  report.cases.rollback.unrelatedDuringRemoval=await run(apps.B,'preview-during-removal','preview');
  const history=cliJson('workflows','history',apps.A.workflow,'--json');
  const original=history.find(row=>row.id===apps.A.v1||row.version_id===apps.A.v1);
  assert.ok(original);
  const restore=cliJson('workflows','restore',apps.A.workflow,String(original.version));
  const restored=restore.current_version_id;
  report.cases.rollback.restore={from:apps.A.v1,current,restored,history};
  assert.equal((await api('GET',workflowPath(apps.A))).current_version_id,restored);
  assert.notEqual(restored,current);
  await setting('auth.providers',rolloutProviders);
  await setting('products',rolloutProducts);
  await waitSettings(rolloutProviders,rolloutProducts);
  const pending=await launch(apps.A,'cedar-restored-pending');
  report.cases.rollback.restoredBeforeApproval={http:pending.status,code:pending.data?.code??null};
  assert.equal(pending.status,403);
  await grant(apps.A,restored);
  const final=await run(apps.A,'cedar-restored','baseline');
  assert.equal(final.version,restored);
  report.cases.rollback.readyAfterReapproval=(await api('GET','/v1/apps/'+apps.A.id)).ready;
  assert.equal(report.cases.rollback.readyAfterReapproval,true);
  report.cases.rollback.final=final;
  const finalCallerIds=cliJson('users','list','--app',apps.A.id,'--json').map(({id})=>id);
  assert.equal(initialCallerIds.length,1);
  assert.deepEqual(finalCallerIds,initialCallerIds);
  report.cases.rollback.originalCallerRetained=true;
  report.cases.rollback.unrelatedAfter=await run(apps.B,'preview-after-restore','preview');
  assert.equal(report.cases.rollback.unrelatedAfter.version,apps.B.v1);
  assert.ok(!report.receipts.some(x=>['cedar-after-revoke','cedar-restored-pending'].includes(x.unit)));
  report.cases.rollback.ledger=ledger();
  report.cases.rollback.status='passed';
}catch(error){
  report.diagnostic=error.message.replaceAll(origin,'[loopback]').replaceAll(base.origin,'[engine]').slice(0,1200);
  if(page) await shot('interrupted').catch(()=>{});
  process.exitCode=1;
}finally{
  save();
  await browser?.close();
  receiver.closeAllConnections();
  await new Promise(resolve=>receiver.close(resolve));
}
