import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,SUBKIT_API_KEY:key,QA_RUNTIME:runtime,QA_RELEASE_TAG:release}=process.env;
const evidence=runtime+'/evidence';
const report={release,started_at:new Date().toISOString(),observed:{},http:[]};
let browser,stage,admin;
const windows={};
const excerpts={};
const now=()=>new Date().toISOString();
const policyFields=({workflow_approvals,eligible_approvers,ready})=>({workflow_approvals,eligible_approvers,ready});
const setupFields=({kind,pair})=>({kind,pair});
const auditFields=({action,actor_type,result,metadata})=>({
  action,actor_type,result,metadata_source_present:Object.hasOwn(metadata,'source'),
});
const exchange=(method,route,status,response,request)=>({
  method,route_segments:route.split('/').filter(Boolean),status,
  ...(request&&{request}),response,
});

async function api(path,{method='GET',status=200,body,session,auth=key}={}){
  const options={method,headers:{...(session?{'x-subkit-csrf':session.csrf??''}:
    auth?{authorization:'Bearer '+auth}:{}),...(body!==undefined&&{'content-type':'application/json'})},
    ...(body!==undefined&&{body:JSON.stringify(body)})};
  const result=session?await session.page.evaluate(async({path,options})=>{
    const response=await fetch(path,{...options,signal:AbortSignal.timeout(12000)});
    return {status:response.status,data:await response.json().catch(()=>null)};
  },{path,options}):await fetch(base+path,{...options,signal:AbortSignal.timeout(12000)})
    .then(async r=>({status:r.status,data:await r.json().catch(()=>null)}));
  report.http.push({method,path,status:result.status,code:result.data?.code});
  assert.equal(result.status,status,method+' '+path+' '+(result.data?.code??''));
  return result.data;
}

async function login(auth){
  const page=await browser.newPage({locale:'en-US'});
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(auth);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(),302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const bootstrap=await api('/v1/cockpit/bootstrap',{session:{page}});
  assert.ok(bootstrap.csrf_token);
  const skip=page.getByTestId('setup-skip');
  if(await skip.waitFor({timeout:4000}).then(()=>true,()=>false))await skip.click();
  return {page,csrf:bootstrap.csrf_token};
}
const setupPath='/v1/identity/me/setup';
const policyPath='/v1/workspace/approval-policy';
const policyAudit='/v1/audit-log?action=workspace.approval_policy_changed';
const setup=()=>api(setupPath,{session:admin});
const policy=(session=admin)=>api(policyPath,{session});
async function shot(name){
  await admin.page.screenshot({path:evidence+'/'+name+'.png',mask:[
    admin.page.locator('input'),admin.page.getByTestId('setup-invitation-link'),
  ]});
}
async function applyChoice(kind,email){
  const page=admin.page;
  await page.getByTestId('settings-setup-change-approver').click();
  const choice=page.getByTestId('setup-approver-'+kind);
  if(email){
    await choice.click();
    await page.getByTestId('setup-approver-email').fill(email);
  }
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===setupPath),
    (email?page.getByTestId('setup-approver-apply'):choice).click(),
  ]);
  assert.equal(response.status(),200);
  return response.json();
}
try{
  assert.equal(new URL(base).hostname,'127.0.0.1');
  stage='settings';
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  admin=await login(key);
  const page=admin.page;
  await page.goto(base+'/cockpit/settings?area=setup');
  const settings=page.getByTestId('settings-setup-change-approver');
  if(!await settings.isVisible()){
    const link=page.getByRole('link',{name:'Setup',exact:true});
    if(await link.count())await link.first().click();
  }
  await settings.waitFor({timeout:10000});
  stage='prepared-invitation';
  windows['552']={from:now()};
  const initial=await policy();
  assert.equal(initial.workflow_approvals,'single');
  await settings.click();
  const options=page.getByTestId('setup-approver');
  await options.waitFor({timeout:8000});
  const pairVisible=await options.getByTestId('setup-approver-pair').isVisible();
  report.observed.initialCockpit={policy:initial,pairVisible,choices:await options.innerText()};
  await shot('initial-choices');
  await settings.click();
  const email='partner@pair-qa.example.invalid';
  const chosen=pairVisible?await applyChoice('pair',email):await api(setupPath,{
    session:admin,method:'PUT',body:{approver:{kind:'pair',email}},
  });
  const partnerId=chosen.approver.user_id;
  report.observed.prepared={approver:chosen.approver,invite_id:chosen.invitation?.invite_id,policy:await policy()};
  assert.equal(chosen.approver.invitation,'pending');
  assert.equal(chosen.approver.pair,'needs_second_approver');
  assert.equal(report.observed.prepared.policy.workflow_approvals,'single');
  assert.ok(chosen.invitation?.plaintext_token);
  if(pairVisible)await page.getByTestId('setup-invitation').waitFor({timeout:8000});
  else {
    await page.reload();
    await page.locator('[data-testid=settings-setup-pair][data-pair=needs_second_approver]').waitFor({timeout:8000});
  }
  await shot('prepared');
  stage='redeem-original-invitation';
  const receipt=await api('/v1/identity/invites/redeem',{method:'POST',auth:null,body:{token:chosen.invitation.plaintext_token}});
  assert.equal(receipt.user_id,partnerId);
  const joined={approver:(await setup()).approver,policy:await policy(),events:(await api(policyAudit)).items};
  report.observed.joined=joined;
  assert.equal(joined.approver.user_id,partnerId);
  assert.equal(joined.approver.pair,'active');
  assert.equal(joined.policy.workflow_approvals,'pair');
  assert.equal(joined.events.filter(e=>e.actor_type==='system').length,1);
  await page.reload();
  await page.locator('[data-testid=settings-setup-pair][data-pair=active]').waitFor();
  await shot('active');
  windows['552'].to=now();
  excerpts['552']=[
    exchange('GET',policyPath,200,policyFields(initial)),
    exchange('PUT',setupPath,200,setupFields(chosen.approver),{approver:{kind:'pair'}}),
    exchange('GET',policyPath,200,policyFields(report.observed.prepared.policy)),
    exchange('GET',setupPath,200,setupFields(joined.approver)),
    exchange('GET',policyPath,200,policyFields(joined.policy)),
  ];
  windows['553-auto']={...windows['552']};

  stage='personal-choice-and-workflow';
  const me=await applyChoice('self');
  assert.deepEqual(me.approver,{kind:'self'});
  report.observed.personal={approver:(await setup()).approver,policy:await policy(),events:(await api(policyAudit)).items};
  assert.deepEqual(report.observed.personal.approver,{kind:'self'});
  assert.equal(report.observed.personal.policy.workflow_approvals,'pair');
  assert.deepEqual(report.observed.personal.events.map(e=>e.id),joined.events.map(e=>e.id));
  await shot('personal-me');
  const partnerKey=await api('/v1/identity/api-keys',{method:'POST',status:201,body:{
    owner_kind:'user',owner_id:partnerId,name:'Disposable workflow reviewer',expires_at:new Date(Date.now()+1200000).toISOString(),
  }});
  const member=await login(partnerKey.plaintext_key);
  assert.equal((await policy(member)).workflow_approvals,'pair');
  const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{
    name:'Prepare weekly stock note',slug:'qa-weekly-stock-note',
    steps:[{id:'note',kind:'transform',language:'javascript',expression:'return {result_markdown:"STOCK-NOTE-READY"};'}],
  }}});
  const workflow='/v1/workflows/'+draft.workflow_id;
  const preview=await api(workflow+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const body={workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
    valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
    max_runs:1,activation:{expected_current_version_id:null}};
  const first=await api(workflow+'/execution-authorities',{session:admin,method:'POST',body,status:409});
  assert.equal(first.code,'pair_approval_required');
  const pending=await api(workflow+'/pair-approvals',{session:admin,method:'POST',body,status:201});
  assert.equal(pending.state,'pending');
  assert.equal(pending.authority_id,null);
  const visible=(await api(workflow+'/pair-approvals?state=pending',{session:member})).items.find(r=>r.id===pending.id);
  assert.equal(visible?.viewer_can_approve,true);
  const approved=await api(workflow+'/pair-approvals/'+pending.id+'/approve',{session:member,method:'POST',status:201});
  assert.equal(approved.pair_approval.state,'approved');
  assert.equal(approved.pair_approval.second_approver.user_id,partnerId);
  const started=await api('/v1/executions',{method:'POST',body:{source:'saved',workflow_id:draft.workflow_id,
    execution_authority_id:approved.authority.id,input:{}}});
  const result=await api('/v1/executions/'+started.execution_id);
  report.observed.workflow={first,pending,visible,approved:approved.pair_approval,result};
  assert.equal(result.status,'succeeded');
  assert.match(result.result_markdown,/STOCK-NOTE-READY/);

  stage='explicit-admin-policy-change';
  windows['553-admin']={from:now()};
  const [change]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===policyPath),
    page.getByTestId('settings-approval-policy-switch').click(),
  ]);
  assert.equal(change.status(),200);
  const changed={response:await change.json(),memberReadback:await policy(member),events:(await api(policyAudit)).items};
  report.observed.explicit=changed;
  assert.equal(changed.memberReadback.workflow_approvals,'single');
  const explicit=changed.events.filter(e=>e.actor_type==='user');
  assert.equal(explicit.length,1);
  assert.equal(explicit[0].actor_id,pending.first_approver.user_id);
  await shot('explicit-single');
  const action='workspace.approval_policy_changed';
  excerpts['553']=[
    exchange('GET',policyPath,200,policyFields(joined.policy)),
    exchange('PUT',policyPath,change.status(),policyFields(changed.response),{workflow_approvals:'single'}),
    exchange('GET',policyPath,200,policyFields(changed.memberReadback)),
    exchange('GET','/v1/audit-log',200,{items:changed.events.map(auditFields)},{query:{action}}),
  ];
  try {
    const filters=new URLSearchParams({action,entry:explicit[0].id});
    await page.goto(base+'/cockpit/audit?'+filters);
    const selectedEvent=page.getByTestId('audit-timeline-event').filter({
      has:page.getByTestId('audit-timeline-entry-open').and(page.locator('[aria-expanded="true"]'))
    });
    await selectedEvent.waitFor({state:'visible',timeout:10000});
    assert.equal(await selectedEvent.count(),1);
    await selectedEvent.locator('summary').click();
    const facts=selectedEvent.getByTestId('audit-detail-facts');
    await facts.waitFor({timeout:10000});
    const rows=page.getByTestId('audit-timeline-entry-open');
    await rows.nth(1).waitFor({timeout:8000});
    assert.equal(await rows.count(),2);
    await selectedEvent.screenshot({path:evidence+'/audit-policy-event.png',
      mask:[page.locator('input'),page.locator('code'),page.getByText(/@|[a-f0-9]{8}-[a-f0-9-]{27}/i)]});
    report.observed.auditScreenshot={rows:2,detail:await selectedEvent.getByTestId('audit-timeline-entry-open').textContent()};
  } catch(error){
    report.observed.auditScreenshot={error:String(error.message).split('\n')[0]};
  }
  windows['553-admin'].to=now();
  report.result=pairVisible?'passed':'confirmed-defect';
}catch(error){
  report.result='incomplete';
  report.interruption={stage,message:String(error.message).split('\n').slice(0,8).join('\n')};
  await shot('interruption').catch(()=>{});
  process.exitCode=1;
}finally{
  writeFileSync(evidence+'/operation-windows.json',JSON.stringify(windows,null,2)+'\n');
  for(const [issue,rows] of Object.entries(excerpts)){
    writeFileSync(evidence+'/http-'+issue+'.json',JSON.stringify(rows,null,2)+'\n');
  }
  report.ended_at=new Date().toISOString();
  await browser?.close();
  writeFileSync(evidence+'/journey.json',JSON.stringify(report,null,2)+'\n');
}
