import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';

const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const {QA_BASE:base,QA_FIXTURE_BASE:fixture,SUBKIT_API_KEY:key,QA_RUNTIME:runtime}=process.env;
const evidence=runtime+'/evidence';
const report={release:PIN.tag,goal:'recover-pending-pair-approval-after-graceful-restart',
  started_at:new Date().toISOString(),variants:[]};
let browser,current,stage;

async function api(path,{method='GET',status=200,body,session,auth=key}={}){
  const options={method,headers:{...(session?{'x-subkit-csrf':session.csrf??''}:
    auth?{authorization:'Bearer '+auth}:{}),...(body!==undefined&&{'content-type':'application/json'})},
    ...(body!==undefined&&{body:JSON.stringify(body)})};
  const result=session?await session.page.evaluate(async({path,options})=>{
    const response=await fetch(path,{...options,signal:AbortSignal.timeout(12000)});
    return {status:response.status,data:await response.json().catch(()=>null)};
  },{path,options}):await fetch(base+path,{...options,signal:AbortSignal.timeout(12000)})
    .then(async r=>({status:r.status,data:await r.json().catch(()=>null)}));
  current?.http.push({method,path,status:result.status,code:result.data?.code});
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
const effects=async()=>{
  const result=await fetch(fixture+'/effects',{signal:AbortSignal.timeout(5000)});
  assert.equal(result.status,200);
  return (await result.json()).effects;
};
async function createReviewer(){
  const user=await api('/v1/identity/users',{method:'POST',status:201,body:{
    email:'reviewer@restart.example.invalid',display_name:'Synthetic reviewer',role:'admin',invite:{},
  }});
  const membership=await api('/v1/identity/invites/redeem',{method:'POST',auth:null,body:{token:user.invite.plaintext_token}});
  assert.equal(membership.user_id,user.id);
  const issued=await api('/v1/identity/api-keys',{method:'POST',status:201,body:{
    owner_kind:'user',owner_id:user.id,name:'Disposable second approver',expires_at:new Date(Date.now()+20*60_000).toISOString(),
  }});
  return {id:user.id,key:issued.plaintext_key};
}
const compactPair=({id,state,authority_id,workflow_version_id,expires_at,first_approver,second_approver,
  expected_manifest_digest,execution_environment,max_runs})=>({
  id,state,authority_id,workflow_version_id,expires_at,expected_manifest_digest,execution_environment,max_runs,
  first_approver_id:first_approver?.user_id,second_approver_id:second_approver?.user_id,
});
function viewAttention(row){
  if(!row)return null;
  return {id:row.id,kind:row.kind,reason:row.reason,subject:row.subject,deadline:row.deadline,actions:row.actions};
}
async function inbox(session,requestId){
  return viewAttention((await api('/v1/attention',{session})).items.find(row=>row.id==='pair:'+requestId));
}
async function screenshot(session,name,workflowName){
  const {page}=session;
  await page.goto(base+'/cockpit');
  const visible=await page.getByText(workflowName,{exact:false}).first()
    .waitFor({timeout:6000}).then(()=>true,()=>false);
  await page.screenshot({path:evidence+'/'+name+'.png',mask:[page.locator('input'),page.getByText(/example\.invalid|qa\.example/i)]});
  return {file:name+'.png',workflow_visible:visible};
}

try{
  for(const endpoint of [base,fixture])assert.equal(new URL(endpoint).hostname,'127.0.0.1');
  stage='configure';
  const reviewer=await createReviewer();
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN??'/usr/bin/chromium',args:['--no-sandbox']});
  const first=await login(key);
  let second=await login(reviewer.key);
  const policy=await api('/v1/workspace/approval-policy',{session:first,method:'PUT',body:{workflow_approvals:'pair'}});
  assert.equal(policy.workflow_approvals,'pair');
  for(let i=0;i<15;i++){
    if((await api('/v1/settings/egress.mode')).value==='permissive')break;
    if(i===14)throw Error('Fixture egress not applied');
    await delay(1000);
  }
  const connector=await api('/v1/connectors',{method:'POST',status:201,body:{
    name:'Synthetic handoff receiver',slug:'restart-handoff',driver:'http',environment:'dev',auth_type:'none',
    base_url:'http://fixture:8081',
  }});

  for(const variant of ['control','restart']){
    current={variant,http:[],checkpoints:[]};
    report.variants.push(current);
    stage=variant+'-submit-first-approval';
    const name='Synthetic handoff '+variant;
    const route='/handoff/'+variant;
    const draft=await api('/v1/workflows/drafts',{method:'POST',status:201,body:{definition:{
      name,slug:'restart-handoff-'+variant,steps:[
        {id:'send',kind:'request',method:'POST',path:route,connector_id:connector.id,body:{handoff:variant}},
      ],
    }}});
    const path='/v1/workflows/'+draft.workflow_id;
    const preview=await api(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
    const pending=await api(path+'/pair-approvals',{session:first,method:'POST',status:201,body:{
      workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,execution_environment:'dev',
      valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
      max_runs:1,activation:{expected_current_version_id:null},
    }});
    assert.equal(pending.state,'pending');
    const invoke=(status,attempt,authority)=>api('/v1/executions',{method:'POST',status,body:{
      source:'saved',workflow_id:draft.workflow_id,input:{},idempotency_key:variant+'-'+attempt,
      ...(authority&&{execution_authority_id:authority}),
    }});
    const count=async()=>(await effects()).filter(item=>item.path===route);
    async function checkpoint(label){
      const list=await api(path+'/pair-approvals',{session:second});
      const open=list.items.find(o=>o.id===pending.id);
      const reviewerInbox=await inbox(second,pending.id);
      const firstInbox=await inbox(first,pending.id);
      const refused=await invoke(409,label);
      const readback={label,approval:open?compactPair(open):null,reviewerInbox,firstInbox,
        rejected_start:refused.code,effects:await count()};
      current.checkpoints.push(readback);
      assert.equal(readback.approval?.state,'pending');
      assert.equal(readback.approval.max_runs,1);
      assert.equal(readback.approval.expected_manifest_digest,preview.digest);
      assert.equal(reviewerInbox?.kind,'pair_approval');
      assert.equal(firstInbox?.kind,'pair_approval_waiting');
      assert.ok(reviewerInbox.actions.some(action=>action.href.includes(pending.id)));
      assert.deepEqual(readback.effects,[]);
      return readback;
    }
    stage=variant+'-pending-before';
    const before=await checkpoint('before');
    current.before_capture=await screenshot(second,variant+'-before',name);
    if(variant==='restart'){
      stage='restart-owned-engine';
      const restart=execFileSync('bash',[process.env.QA_RESTART_ACTION],{encoding:'utf8',timeout:100000});
      current.restart=restart.trim().split('\n');
      assert.match(restart,/engine_stop=exited 0 false/);
      const timestamps=restart.match(/engine_start_(?:before|after)=(.*)/g);
      assert.equal(timestamps.length,2);
      assert.notEqual(timestamps[0].split('=')[1],timestamps[1].split('=')[1]);
      await second.page.context().close();
      second=await login(reviewer.key);
      stage='restart-pending-after';
      const after=await checkpoint('after');
      for(const field of ['approval','reviewerInbox','firstInbox'])assert.deepEqual(after[field],before[field]);
      current.after_capture=await screenshot(second,'restart-after-fresh-reviewer',name);
    }
    stage=variant+'-approve-and-read-single-effect';
    const approved=await api(path+'/pair-approvals/'+pending.id+'/approve',{session:second,method:'POST',status:201});
    current.approved={pair:compactPair(approved.pair_approval),authority:approved.authority.id,reviewer:reviewer.id};
    assert.equal(approved.pair_approval.state,'approved');
    assert.equal(approved.pair_approval.id,pending.id);
    assert.equal(approved.pair_approval.second_approver.user_id,reviewer.id);
    assert.notEqual(approved.pair_approval.first_approver.user_id,reviewer.id);
    assert.equal(approved.pair_approval.authority_id,approved.authority.id);
    assert.deepEqual(await count(),[]);
    assert.equal(await inbox(second,pending.id),null);
    const run=await invoke(200,'approved',approved.authority.id);
    current.run={id:run.execution_id,status:run.status,output:run.output};
    assert.equal(run.status,'succeeded');
    const readback=await count();
    assert.equal(readback.length,1);
    assert.deepEqual(readback[0].body,{handoff:variant});
    assert.equal(run.output?.id,readback[0].id);
    const repeated=await invoke(409,'second-start',approved.authority.id);
    assert.equal(repeated.code,'execution_authority_unavailable');
    assert.deepEqual(await count(),readback);
    const audit=await api('/v1/audit-log?resource_type=workflow&resource_id='+draft.workflow_id);
    const decision=audit.items.find(row=>row.action==='workflow.pair_approval_approved'&&row.actor_id===reviewer.id);
    assert.ok(decision);
    current.outcome={effect:readback[0],retry:repeated.code,audit_actor:decision.actor_id};
    current.result='passed';
  }
  report.result='passed';
}catch(error){
  report.result='incomplete';
  report.interruption={stage,error:String(error.message).split('\n').slice(0,12).join('\n')};
  process.exitCode=1;
}finally{
  await browser?.close();
  report.finished_at=new Date().toISOString();
  writeFileSync(evidence+'/approval-restart.json',JSON.stringify(report,null,2)+'\n');
}
