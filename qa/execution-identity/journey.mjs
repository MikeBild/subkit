import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={started:new Date().toISOString(),release:process.env.QA_RELEASE_TAG,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  (report.http ??= []).push({method,path:path.split('?')[0].replace(/[a-f0-9-]{36}/g,':id'),status:response.status,code:data?.code});
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline',
})).data;
async function account(name, role) {
  const user = (await api('/v1/identity/users', boot.api_key, 'POST', {
    email: name + '@example.test', display_name: name, role, invite: {},
  }, 201)).data;
  await api('/v1/identity/invites/redeem', null, 'POST', {token: user.invite.plaintext_token});
  const key = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user.id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).data.plaintext_key;
  return {id: user.id, key, role};
}
const planner=await account('qa-task-owner','member');
const operator=await account('qa-run-operator','member');
const approver=await account('qa-approving-admin','admin');
const reviewer=await account('qa-audit-reviewer','admin');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
async function signIn(context, actor) {
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  async function login() {
    await page.goto(base.href);
    await test(page, 'auth-provider-api-key').click();
    const key = page.locator('input[name=api_key]').filter({visible:true}).first();
    await key.fill(actor.key);
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method()==='POST' &&
        new URL(response.url()).pathname==='/v1/identity/login/start'),
      key.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let response = await login();
  if (response.status()===429) {
    const retryAfter = Number(response.headers()['retry-after']);
    const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60;
    assert.ok(seconds<=120,'login cooldown exceeds the bounded run budget');
    report.loginCooldowns ??= [];
    report.loginCooldowns.push({http:429,seconds});
    await new Promise(resolve=>setTimeout(resolve,(seconds+1)*1000));
    response = await login();
  }
  assert.equal(response.status(),302,'browser login response');
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = test(page,'setup-skip');
  const nav = test(page,'nav-tasks');
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  const session = await page.evaluate(async id => {
    const data = await (await fetch('/v1/cockpit/bootstrap')).json();
    return {match: data.principal?.id === id, permissions: (data.permissions ?? []).filter(p => /^task(?:_run)?:/.test(p)).sort()};
  }, actor.id);
  assert.equal(session.match, true, 'browser account must match provisioned actor');
  report.roles ??= {};
  report.roles[actor.id] = session.permissions;

  return page;
}
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true}),
]});
const get=async(path,key=reviewer.key)=>(await api(path,key)).data;
const statusKeys=['action','actor_type','actor_id','request_source','origin_source','access_type','resource_id','task_id','task_run_id','trace_id'];
const project=(row,keys)=>Object.fromEntries(keys.map(key=>[key,row[key]??null]));
const readAudit=async q=>(await get('/v1/audit-log?'+new URLSearchParams(q))).items.map(row=>project(row,statusKeys));
async function session(actor){
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
  await context.route('**/*',r=>new URL(r.request().url()).origin===base.origin?r.continue():r.abort());
  return signIn(context,actor);
}
async function browserPost(page,path,data){
  const outcome=await page.evaluate(async({path,data})=>{
    const session=await (await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},body:JSON.stringify(data)});
    return {status:res.status,body:await res.json()};
  },{path,data});
  (report.http??=[]).push({method:'POST',path:path.replace(/[a-f0-9-]{36}/g,':id'),status:outcome.status,code:outcome.body?.code});
  return outcome;
}
async function workflow(page,definition){
  const draft=(await api('/v1/workflows/drafts',reviewer.key,'POST',{definition},201)).data;
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await get(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  const activated=await browserPost(page,path+'/activate-draft',{workflow_version_id:draft.version_id,expected_current_version_id:null,
    execution_environment:'dev',expected_manifest_digest:preview.digest});
  assert.equal(activated.status,200,activated.body?.code);
  return {path,id:draft.workflow_id,version:draft.version_id,preview};
}
const transform={id:'calculate',kind:'transform',language:'javascript',expression:'return { total: 2 + 3 };'};
async function goal(id,fn){
  const row={id,status:'inconclusive'};outcomes.push(row);
  try {await fn(row); row.status='passed';}
  catch(error){ row.error=String(error.message).replaceAll(base.origin,'[loopback]').slice(0,1100);process.exitCode=1; }
  finally {save();}
}
try {
  const adminPage=await session(approver);
  const operatorPage=await session(operator);
  const ownerPage=await session(planner);
  const reviewPage=await session(reviewer);
  report.actors={operator:operator.id,owner:planner.id,approver:approver.id,reviewer:reviewer.id};
  if (process.env.QA_IDENTITY_CASE!=='schedule') await goal('execution-reviewer-distinguishes-caller-from-approver-in-parent-and-child',async row=>{
    row.expected='Both run records identify the initiating member, and the authority identifies the separately signed-in approving admin.';
    const child=await workflow(adminPage,{name:'QA inventory total',slug:'qa-inventory-total',steps:[transform],output_transform:'$scope.calculate.data'});
    const parent=await workflow(adminPage,{name:'QA inventory dispatch',slug:'qa-inventory-dispatch',steps:[
      {id:'child',kind:'call',workflow_slug:'qa-inventory-total',input:{}},
    ],output_transform:'$scope.child.data.output'});
    assert.ok(parent.preview.manifest.calls.some(call=>call.workflow_version_id===child.version));
    const grant=await browserPost(adminPage,parent.path+'/execution-authorities',{workflow_version_id:parent.version,
      execution_environment:'dev',expected_manifest_digest:parent.preview.digest,
      valid_from:parent.preview.suggested_bounds.valid_from,valid_until:new Date(Date.now()+1800000).toISOString(),max_runs:2,start_run:false});
    assert.equal(grant.status,201,grant.body?.code);
    row.approval=project(await get(parent.path+'/execution-authorities/'+grant.body.id),['id','created_by','workflow_version_id']);
    const started=await browserPost(operatorPage,'/v1/executions',{source:'saved',workflow_id:parent.id,input:{},execution_authority_id:grant.body.id});
    row.start={http:started.status,status:started.body?.status,code:started.body?.code,execution_id:started.body?.execution_id,output:started.body?.output};
    assert.equal(started.status,200,started.body?.code);
    assert.equal(started.body.status,'succeeded');
    assert.deepEqual(started.body.output,{total:5});
    const root='/v1/executions';
    const parentRun=await get(root+'/'+started.body.execution_id);
    const children=(await get(root+'?parent_execution_id='+parentRun.id)).items;
    assert.equal(children.length,1);
    const childRun=await get(root+'/'+children[0].id);
    const fields=['id','workflow_id','workflow_version_id','parent_execution_id','execution_authority_id','status','caller','request_source'];
    row.parent=project(parentRun,fields);
    row.child=project(childRun,fields);
    row.child_steps=(await get(root+'/'+childRun.id+'/steps')).items?.map(s=>project(s,['step_key','status','output_preview']));
    assert.equal(childRun.status,'succeeded');
    assert.equal(childRun.workflow_version_id,child.version);
    assert.equal(childRun.parent_execution_id,parentRun.id);
    await reviewPage.goto(base.origin+'/cockpit/runs/'+parentRun.id);
    await test(reviewPage,'run-detail-steps').waitFor();
    await shot(reviewPage,'parent-run');
    await reviewPage.goto(base.origin+'/cockpit/runs/'+childRun.id);
    await test(reviewPage,'run-detail-steps').waitFor();
    await shot(reviewPage,'child-run');
    assert.equal(row.approval.created_by,approver.id);
    assert.equal(parentRun.execution_authority_id,grant.body.id);
    for (const execution of [parentRun,childRun]) {
      assert.equal(execution.caller.principal_id,operator.id);
      assert.equal(execution.caller.kind,'user');
    }
    assert.equal(childRun.caller.origin_execution_id,parentRun.id);
  });

  if (process.env.QA_IDENTITY_CASE!=='parent') await goal('task-auditor-distinguishes-scheduler-owner-and-admin-approver',async row=>{
    row.expected='The due occurrence links a real scheduler run, the run operates as the owner, and the standing permission identifies the separate approving admin.';
    const scheduled=await workflow(adminPage,{name:'QA scheduled inventory total',slug:'qa-scheduled-total',
      steps:[transform],output_transform:'$scope.calculate.data',tool_effect:'read',
      input_schema:{type:'object',properties:{}}});
    const due=new Date(Math.ceil((Date.now()+49000)/1000)*1000);
    row.workflow={id:scheduled.id,version:scheduled.version};
    row.due_at=due.toISOString();
    const goal='QA dated dispatch | Run the bound workflow qa-scheduled-total and report QA_TOTAL=5.';
    const name='QA dated dispatch attribution';
    const created=(await api('/v1/tasks',planner.key,'POST',{name,goal,done_when:'Return labeled QA_TOTAL=5.',
      plan:{title:name,goal,steps:[{id:'review-ledger',label:'Review ledger',criterion:{kind:'assessment',description:'Return total.',result:null},
        depends_on:[],evidence_ids:[],note:null,progress:'open',next_action:null}],cancelled:false,completion_step_id:null},
      bindings:{workflow_ids:[scheduled.id],connector_ids:[],skill_slugs:[],web_search:false},environment:'dev',max_turns:1,run_deadline_minutes:60,
      schedule_run_at:due.toISOString(),schedule_timezone:'UTC'},201)).data;
    const path='/v1/tasks/'+created.id;
    row.task=project(await get(path,planner.key),['id','owner_id','schedule_run_at','schedule_timezone','next_run_at']);
    assert.equal(row.task.owner_id,planner.id);
    await ownerPage.goto(base.origin+'/cockpit/tasks/'+created.id);
    await test(ownerPage,'detail-tasks').waitFor();
    await adminPage.goto(base.origin+'/cockpit/tasks/'+created.id);
    await test(adminPage,'task-strip-allow').click();
    const [grant]=await Promise.all([
      adminPage.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/grants'),
      test(adminPage,'task-grant-confirm').click(),
    ]);
    row.grant_http=grant.status();
    assert.equal(grant.status(),201);
    const grants=(await get(path+'/grants')).items;
    assert.equal(grants.length,1);
    row.grant=project(grants[0],['id','created_by','task_id']);
    await shot(adminPage,'admin-standing-permission');
    row.pre_due_runs=(await get(path+'/runs')).items.length;
    assert.equal(row.pre_due_runs,0);
    assert.ok(Date.now()<due.getTime());
    save();
    const deadline=due.getTime()+95000;
    let run;
    do {
      run=(await get(path+'/runs')).items.find(x=>!['running','queued','sleeping'].includes(x.state));
      if(run)break;
      await pause(1200);
    } while(Date.now()<deadline);
    assert.ok(run,'No settled task run after the real due time');
    row.run=project(run,['id','state','turns_used','trigger','started_by','grant_id','created_at','conversation_id','trace_id','failure_code']);
    row.occurrence=(await get(path+'/schedule-occurrences')).items.find(x=>x.task_run_id===run.id);
    assert.ok(row.occurrence,'No matching occurrence');
    const executions=(await get('/v1/executions?workflow_id='+scheduled.id)).items;
    row.bound_executions=await Promise.all(executions.map(async x=>project(await get('/v1/executions/'+x.id),
      ['id','status','caller','workflow_version_id','request_source'])));
    const conversation=await get('/v1/conversations/'+run.conversation_id,planner.key);
    row.owner_readback={owner:conversation.owner?.id??conversation.conversation?.owner_id??conversation.conversation?.created_by,
      result:conversation.messages.filter(x=>x.role==='assistant').flatMap(x=>x.parts??[]).filter(x=>x.type==='text').map(x=>x.text)};
    row.grant_audit=(await readAudit({actor_id:approver.id,action:'task.authority_granted'})).filter(x=>x.resource_id===row.grant.id);
    row.run_audit=await readAudit({task_run_id:run.id});
    row.task_access_audit=await readAudit({task_run_id:run.id,access_type:'task_run'});
    await reviewPage.goto(base.origin+'/cockpit/audit?task_id='+created.id);
    await reviewPage.getByText(/audit log|audit trail/i).filter({visible:true}).first().waitFor({timeout:8000}).catch(()=>{});
    await shot(reviewPage,'task-audit');
    assert.equal(row.grant.created_by,approver.id);
    assert.equal(row.run.trigger,'once');
    assert.equal(row.run.started_by,null);
    assert.equal(row.run.grant_id,row.grant.id);
    assert.equal(Date.parse(row.occurrence.due_at),due.getTime());
    assert.equal(row.grant_audit.length,1);
    assert.ok(row.run_audit.some(x=>x.action==='task_run.started'&&x.actor_type==='system'&&x.actor_id===null&&x.request_source==='scheduler'));
    assert.ok(row.run_audit.some(x=>x.access_type==='task_run'&&x.task_id===created.id&&x.task_run_id===run.id));
    assert.equal(row.owner_readback.owner,planner.id);
    assert.equal(row.bound_executions.length,1);
    const execution=row.bound_executions[0];
    assert.equal(execution.status,'succeeded');
    assert.equal(execution.caller.principal_id,planner.id);
    assert.equal(execution.caller.verified_by,'task_run');
    assert.ok(row.owner_readback.result.some(text=>text.includes('QA_TOTAL=5')));
    row.expected+=' The documented Task run access filter retains the scheduler start and claim for this run.';
    row.missing_under_task_run_access=['task_run.started','task.schedule_claimed']
      .filter(action=>row.run_audit.some(x=>x.action===action) && !row.task_access_audit.some(x=>x.action===action));
    if(row.missing_under_task_run_access.length){
      await reviewPage.goto(base.origin+'/cockpit/audit?task_run_id='+run.id+'&access_type=task_run');
      await reviewPage.getByText(/audit log|audit trail/i).filter({visible:true}).first().waitFor({timeout:8000}).catch(()=>{});
      await shot(reviewPage,'task-audit-filtered');
      row.status='failed';
      throw Error('Task run access filter omits '+row.missing_under_task_run_access.join(', '));
    }
  });
} catch(error) {
  report.blocker=String(error.message).replaceAll(base.origin,'[loopback]');process.exitCode=1;
} finally {
  report.finished=new Date().toISOString();
  await browser.close();
  save();
}
