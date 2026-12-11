import { createAgentFromChat } from '../../lib/create-agent-from-chat.mjs';
import { finishPersonalSetup } from '../../lib/personal-setup.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const { QA_BASE: base, QA_FIRST_OUTPUT: evidence, QA_FIRST_BOOTSTRAP: token, CHROMIUM_BIN } = process.env;
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(evidence && token);
mkdirSync(evidence, { recursive: true });
const report = { release: process.env.QA_RELEASE_TAG??PIN.tag, engine: process.env.QA_FIRST_ENGINE_SHA, machine: process.env.QA_FIRST_MACHINE_SHA, cases: [] };
const save = () => writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
const setupPath = '/v1/identity/me/setup';
let browser, admin, sink;
async function api(path, key, body, expected = body ? 201 : 200) {
  const reply = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  const data = await reply.json().catch(() => ({}));
  assert.equal(reply.status, expected, path + ' ' + (data.code ?? ''));
  return data;
}
const open = (page, path) => page.goto(base + '/cockpit' + path);
const screenshot = (page, name) => page.screenshot({ path: evidence + '/' + name + '.png',
  mask: [page.locator('input,textarea')] });
const shown = locator => locator.waitFor({ timeout: 12000 });
async function signIn(key) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  page.setDefaultTimeout(12000);
  async function submit() {
    await page.goto(new URL('/v1/identity/login/start?redirect_to=/cockpit', base).href);
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
    await field.fill(key);
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
      field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    return response;
  }
  let login = await submit();
  if (login.status() === 429) {
    const header = Number(login.headers()['retry-after']);
    const seconds = Number.isFinite(header) && header > 0 ? header : 60;
    (report.loginCooldowns ??= []).push({http:429,seconds});
    if (seconds <= 120) {
      await delay((seconds + 1) * 1000);
      login = await submit();
    }
  }
  assert.equal(login.status(), 302, 'Cockpit login HTTP ' + login.status());
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  return page;
}
async function openPersonalSetup(page) {
  const setup = page.getByTestId('setup-page');
  await shown(setup.or(page.getByTestId('nav-settings')).first());
  if (await setup.isVisible()) return;
  await open(page, '/settings?area=setup');
  await page.getByTestId('settings-setup-open').click();
  await shown(setup);
}
async function noPrompt(page) {
  await shown(page.getByTestId('nav-chat'));
  assert.equal(await page.getByTestId('setup-skip').isVisible(), false);
  assert.equal(await page.getByTestId('setup-conversation').isVisible(), false);
  await open(page, '/chat/new');
  await shown(page.getByTestId('chat-starters'));
  assert.equal(await page.getByTestId('setup-skip').isVisible(), false);
  return { setupPrompt: false, chatUsable: true };
}
async function writeSetup(page, action) {
  const [reply] = await Promise.all([page.waitForResponse(r => r.request().method() === 'PUT' &&
    new URL(r.url()).pathname === setupPath), action()]);
  return { http: reply.status(), sent: reply.request().postDataJSON() };
}
async function goal(id, expected, action) {
  const row = { id, expected, status: 'inconclusive' };
  report.cases.push(row);
  try {
    await action(row);
    if (row.status === 'inconclusive') row.status = 'passed';
  } catch (error) {
    row.error = String(error.message).split('\n')[0];
    row.location=error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0];
    process.exitCode = 1;
  } finally {
    save();
  }
}
async function task(page, key, label) {
  await page.getByTestId('nav-tasks').click();
  const legacy = page.getByTestId('tasks-new');
  const modern = page.getByTestId('agents-new');
  await legacy.or(modern).first().waitFor();
  if (await modern.isVisible()) {
    const request = { name: 'QA settings ' + label, goal: 'Count the synthetic harbor queue',
      done_when: 'Return a two-line synthetic count.' };
    const created = await createAgentFromChat(page, request);
    const persisted = await api('/v1/tasks/' + created.id, key);
    assert.equal(persisted.id, created.id);
    assert.equal(persisted.goal, request.goal);
    assert.equal(persisted.done_when, request.done_when);
    return { entry: 'chat', taskId: created.id, environmentSpecified: false, persistedEnvironment: persisted.environment };
  }
  await legacy.click();
  await page.locator('#task-form-goal').fill('QA ' + label + ' synthetic harbor queue');
  await page.locator('#task-form-done-when').fill('Return a two-line synthetic count.');
  const hint=page.getByTestId('task-form-environment-default');
  const text=await hint.isVisible()?await hint.innerText():null;
  await screenshot(page,label+'-task-default');
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/tasks'),
    page.getByRole('dialog').locator('button[type=submit]').filter({ visible: true }).first().click(),
  ]);
  assert.equal(response.status(), 201);
  const created = await response.json();
  const persisted = await api('/v1/tasks/' + created.id, key);
  assert.equal(persisted.id,created.id);
  return { hint:text, taskId:created.id, browserEnvironment:response.request().postDataJSON().environment, persistedEnvironment:persisted.environment };
}
const nomineeEmail='future-approver@example.test';
const workflowTitle='QA first-use inventory approval';
async function keyFor(user, label){
  return (await api('/v1/identity/api-keys',admin,{owner_kind:'user',owner_id:user,name:label})).plaintext_key;
}
async function redeem(invite){
  return api('/v1/identity/invites/redeem',null,{token:invite},200);
}
async function member(display,email){
  const user=await api('/v1/identity/users',admin,{email,display_name:display,role:'member',invite:{}});
  const identity=await redeem(user.invite.plaintext_token);
  assert.equal(identity.user_id,user.id);
  return {id:user.id,key:identity.api_key};
}
async function pagePrincipal(page,id){
  const principal=await page.evaluate(async()=> (await (await fetch('/v1/cockpit/bootstrap')).json()).principal.id);
  assert.equal(principal,id);
}
async function users(){
  return (await api('/v1/identity/users',admin)).items.filter(row=>row.email===nomineeEmail)
    .map(({id,status,role})=>({id,status,role}));
}
function facts(data){
  const {approver,unset,default_environment,notifications,updated_at}=data;
  return {approver,unset,default_environment,notifications,updated_at};
}
async function findAttention(key,id){
  const row=(await api('/v1/attention',key)).items.find(x=>x.subject?.id===id&&x.reason==='version_awaiting_approval');
  return row?{id:row.id,reason:row.reason,waiting_on:row.waiting_on??null}:null;
}
async function visibleAttention(page, id){
  await page.getByTestId('nav-intake').click();
  await shown(page.getByTestId('inbox-page'));
  const subject = await page.evaluate(async attentionId => {
    const response = await fetch('/v1/attention');
    if (!response.ok) throw new Error('Inbox readback HTTP ' + response.status);
    const data = await response.json();
    return data.items.find(item => item.id === attentionId)?.subject?.name;
  }, id);
  assert.equal(subject, workflowTitle);
  const title = page.getByTestId('inbox-page').getByText(workflowTitle, { exact: true });
  await shown(title);
  return { id, title: await title.innerText() };
}
try{
  const boot=await api('/v1/bootstrap/complete',null,{token,admin_email:'binding-admin@example.test',
    ...(process.env.QA_OPENAI_URL && { llm_provider: 'openai', llm_api_key: 'synthetic-offline', llm_model: 'qa-offline' }),
    tenant_name:'Synthetic Setup Binding'},200);
  assert.ok(boot.api_key, 'workspace bootstrap issues the key for member provisioning');
  admin=boot.api_key;
  const adminKey=await keyFor(boot.user_id,'People operator');
  const requester=await member('Synthetic Nomination Owner','binding-requester@example.test');
  const defer=await member('Synthetic Defaults Owner','binding-defaults@example.test');
  const untouched=await member('Synthetic Untouched Member','binding-control@example.test');
  browser=await chromium.launch({executablePath:CHROMIUM_BIN??'/usr/bin/chromium'});
  report.chromium=browser.version();
  report.workspace=boot.tenant_id;
  await goal('fresh-member-recommended-defaults-control','Not now persists the recommended environment, approver and notification schedule while an untouched member can open Setup with unanswered questions. A new task with no explicit environment uses Test.',async row=>{
    let page=await signIn(defer.key);
    await openPersonalSetup(page);
    const skip=page.getByTestId('setup-skip');
    await shown(skip);
    const before=await api(setupPath,defer.key);
    row.before=facts(before);
    row.save=await writeSetup(page,()=>skip.click());
    assert.equal(row.save.http,200);
    const after=await api(setupPath,defer.key);
    row.after=facts(after);
    row.recommended=before.recommended;
    for(const [field,value] of Object.entries(before.recommended))assert.deepEqual(after[field],value,field);
    assert.deepEqual(after.unset,[]);
    await page.context().close();
    page=await signIn(defer.key);
    await pagePrincipal(page,defer.id);
    row.fresh=await noPrompt(page);
    await open(page,'/settings?area=setup');
    const notification = page.getByTestId('settings-setup-value-notify');
    await shown(notification);
    row.notificationLabel = await notification.innerText();
    row.freshNotification = (await api(setupPath, defer.key)).notifications;
    assert.deepEqual(row.freshNotification, before.recommended.notifications);
    if (row.freshNotification.mode === 'immediately') {
      assert.equal(row.notificationLabel, 'Right away');
    } else {
      assert.deepEqual(row.freshNotification, {
        mode: 'working_hours', from: '07:00', to: '22:00', days: [1, 2, 3, 4, 5, 6, 7],
      });
      assert.ok(row.notificationLabel.includes('Working hours every day 07:00–22:00'));
    }
    await screenshot(page,'member-recommended-notifications');
    const control=await signIn(untouched.key);
    await openPersonalSetup(control);
    await shown(control.getByTestId('setup-skip'));
    await pagePrincipal(control,untouched.id);
    row.untouched=facts(await api(setupPath,untouched.key));
    assert.ok(row.untouched.unset.length);
    await screenshot(control,'untouched-member-first-use');
    await control.context().close();
    row.connectorsBefore=(await api('/v1/connectors',defer.key)).items.length;
    assert.equal(row.connectorsBefore,0);
    row.task=await task(page,defer.key,'member-recommended');
    row.connectors=[];
    let sinkBase;
    if(process.env.QA_FIRST_USE_TEST_SINK==='1'){
      mkdirSync('evidence',{recursive:true});
      sink=spawn(process.execPath,[new URL('../../task-personas/provider.mjs',import.meta.url).pathname,'sink-port'],{stdio:'ignore'});
      for(let x=0;x<80&&!existsSync('sink-port');x++)await delay(100);
      sinkBase='http://127.0.0.1:'+readFileSync('sink-port','utf8').trim();
      const requestedEgress=process.env.QA_FIRST_USE_SINK_EGRESS;
      assert.ok(requestedEgress===undefined||requestedEgress==='permissive');
      for(const [setting,value] of [
        ...(requestedEgress?[['egress.mode',requestedEgress]]:[]),
        ['llm.providers.openai.base_url',sinkBase+'/v1'],['llm.providers.openai.api_key','synthetic-offline'],
        ['llm.providers.openai.model','qa-offline'],['llm.provider','openai'],
        ['llm.model?tenant='+boot.tenant_id,'qa-offline'],['llm.provider?tenant='+boot.tenant_id,'openai'],
        ['llm.api_key?tenant='+boot.tenant_id,'synthetic-offline'],
      ]){
        const r=await fetch(base+'/v1/settings/'+setting,{method:'PUT',
          headers:{authorization:'Bearer '+admin,'content-type':'application/json'},body:JSON.stringify({value})});
        assert.equal(r.status,200,setting.split('?')[0]);
      }
      row.egress=(await api('/v1/settings/egress.mode',admin)).value;
      if(requestedEgress)assert.equal(row.egress,requestedEgress);
    }
    for(const environment of ['dev','prod']){
      const connector=await api('/v1/connectors',defer.key,{name:'Synthetic '+environment,
        slug:'qa-default-'+environment,driver:'http',auth_type:'none',
        base_url:sinkBase??'https://fixture.example.test',environment});
      row.connectors.push({id:connector.id,environment:connector.environment});
    }
    let testWorkflow;
    if(sinkBase){
      const definition={name:'QA environment Test sink',slug:'qa-held-permit',input_schema:{type:'object'},
        steps:[{id:'read-test',kind:'request',method:'GET',path:'/qa-environment/test',connector_id:row.connectors[0].id}]};
      testWorkflow=await api('/v1/workflows/drafts',admin,{definition});
      const path='/v1/workflows/'+testWorkflow.workflow_id+'/versions/'+testWorkflow.version_id;
      const preview=await api(path+'/authority-preview?environment=dev',admin);
      const operator=await signIn(await keyFor(boot.user_id,'Workflow preview operator'));
      const activated=await operator.evaluate(async ({path,id,digest})=>{
        const session=await (await fetch('/v1/cockpit/bootstrap')).json();
        const r=await fetch(path+'/activate-draft',{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':session.csrf_token},
          body:JSON.stringify({workflow_version_id:id,expected_current_version_id:null,expected_manifest_digest:digest,execution_environment:'dev'})});
        return {http:r.status,code:(await r.json()).code};
      },{path:'/v1/workflows/'+testWorkflow.workflow_id,id:testWorkflow.version_id,digest:preview.digest});
      row.workflowActivation=activated;
    }
    if(process.env.QA_FIRST_USE_REMEDIATION==='1'){
      const path='/v1/tasks/'+row.task.taskId;
      const runCount=async()=> (await api(path+'/runs',defer.key)).total;
      row.remediation={before:{environment:row.task.persistedEnvironment,runs:await runCount()}};
      assert.equal(row.remediation.before.runs,0);
      await open(page,'/tasks/'+row.task.taskId);
      await page.getByTestId('task-menu').click();
      await page.getByTestId('task-menu-edit').click();
      await page.getByTestId('task-form-more-toggle').click();
      const environments=page.getByTestId('task-form-environment');
      await environments.getByText('Test',{exact:true}).click();
      if(testWorkflow){
        await page.getByTestId('task-form-workflows').getByRole('checkbox',{name:'QA environment Test sink',exact:true}).check();
      }
      await screenshot(page,'correct-existing-task-to-test');
      const [saved]=await Promise.all([
        page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname===path),
        page.getByRole('dialog').locator('button[type=submit]').filter({visible:true}).first().click(),
      ]);
      row.remediation.saveHttp=saved.status();
      const actual=await api(path,defer.key);
      row.remediation.after={id:actual.id,environment:actual.environment,revision:actual.revision,runs:await runCount()};
      assert.deepEqual(row.remediation.after,{id:row.task.taskId,environment:'dev',revision:2,runs:0});
      if(testWorkflow){
        assert.deepEqual(actual.bindings.workflow_ids,[testWorkflow.workflow_id]);
        const [started]=await Promise.all([
          page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/runs'),
          page.getByTestId('task-start').click(),
        ]);
        assert.equal(started.status(),201);
        const run=await started.json();
        for(let x=0;x<25;x++){
          const r=await api('/v1/task-runs/'+run.id,defer.key);
          row.remediation.run={id:r.id,state:r.state,waiting_reason:r.waiting_reason,failure_code:r.failure_code};
          if(r.state!=='running')break;
          await delay(1000);
        }
        row.remediation.calls=await fetch(sinkBase+'/qa-receiver').then(r=>r.json());
        const executions=await api('/v1/executions?workflow_id='+testWorkflow.workflow_id,defer.key);
        row.remediation.executions=[];
        for(const item of executions.items){
          const steps=await api('/v1/executions/'+item.id+'/steps',defer.key);
          row.remediation.executions.push({id:item.id,status:item.status,
            steps:steps.items.map(({status,error})=>({status,code:error?.code}))});
        }
        row.remediation.sinkVerdict=row.remediation.calls.length===1&&
          row.remediation.calls[0].path==='/qa-environment/test'?'test-only':
          row.remediation.executions.some(e=>e.steps.some(step=>step.code==='egress_blocked'))?'egress-blocked':'unverified';
        await screenshot(page,'intentional-task-run');
        if(process.env.QA_FIRST_USE_SINK_EGRESS==='permissive'){
          assert.equal(row.remediation.sinkVerdict,'test-only');
          assert.ok(row.remediation.executions.some(e=>e.status==='success'||e.status==='succeeded'));
        }
      }
    }
    row.bothEnvironments=await task(page,defer.key,'member-with-environment-choices');
    assert.equal(row.bothEnvironments.persistedEnvironment,'dev');
    if(row.task.persistedEnvironment!=='dev')row.status='failed';
  });

  if(process.env.QA_FIRST_USE_REMEDIATION!=='1')await goal('first-use-unknown-approver-binds-after-invitation','An ordinary member saves the unknown nominee without creating an invitation. After an administrator invites them and they join, the saved choice binds without a second save and new approval attention routes to them.',async row=>{
    const audit=async()=> (await api('/v1/audit-log?limit=100',admin)).items;
    const person=await signIn(requester.key);
    await pagePrincipal(person,requester.id);
    await openPersonalSetup(person);
    const select=id=>person.getByTestId('setup-'+id).click();
    const baseline=await audit();
    const baselineIds=new Set(baseline.map(x=>x.id));
    row.newMembersBefore=await users();
    assert.deepEqual(row.newMembersBefore,[]);
    await select('job-other');
    await person.getByTestId('setup-job-other-input').fill('Review the synthetic inventory count');
    await select('job-apply');
    row.writes = await finishPersonalSetup(person, {
      openSettings: () => open(person, '/settings?area=setup'),
      writeSetup, services: ['slack'], nominee: nomineeEmail, environment: 'dev',
    });
    row.nomination = row.writes.approver ?? row.writes.summary;
    await screenshot(person, 'member-nomination-settings');
    const before=await api(setupPath,requester.key);
    row.beforeAdmin={settings:facts(before),users:await users(),
      audit:(await audit()).filter(x=>!baselineIds.has(x.id)&&x.actor_id===requester.id).map(x=>x.action)};
    assert.equal(before.approver.email,nomineeEmail);
    assert.equal(before.approver.user_id,null);
    assert.deepEqual(row.beforeAdmin.users,[]);
    assert.ok(row.beforeAdmin.audit.includes('user.setup_updated'));
    const adminPage=await signIn(adminKey);
    await adminPage.getByTestId('setup-skip').or(adminPage.getByTestId('nav-settings')).first().waitFor();
    if(await adminPage.getByTestId('setup-skip').isVisible()){
      await adminPage.getByTestId('setup-skip').click();
      await adminPage.getByTestId('setup-skip').waitFor({state:'hidden'});
    }
    await open(adminPage,'/settings?area=people');
    await adminPage.getByRole('button',{name:/invite person|invite someone|new person/i}).first().click();
    const dialog=adminPage.getByTestId('people-create-dialog');
    await dialog.getByTestId('people-create-email').fill(nomineeEmail);
    await dialog.getByTestId('people-create-display-name').fill('Synthetic Future Approver');
    const [created]=await Promise.all([
      adminPage.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/v1/identity/users'),
      dialog.getByRole('button',{name:'Create invitation',exact:true}).click(),
    ]);
    assert.equal(created.status(),201);
    const invited=await created.json();
    row.pending={users:await users(),settings:facts(await api(setupPath,requester.key)),inviteHttp:created.status()};
    assert.deepEqual(row.pending.users,[{id:invited.id,status:'invited',role:'member'}]);
    assert.equal(row.pending.settings.approver.invitation,'pending');
    await screenshot(adminPage,'admin-invitation');
    const joined=await redeem(invited.invite.plaintext_token);
    assert.equal(joined.user_id,invited.id);
    const nominee=await signIn(joined.api_key);
    await pagePrincipal(nominee,invited.id);
    await openPersonalSetup(nominee);
    await writeSetup(nominee,()=>nominee.getByTestId('setup-skip').click());
    const linked=await api(setupPath,requester.key);
    row.joined={users:await users(),settings:facts(linked)};
    assert.deepEqual(row.joined.users,[{id:invited.id,status:'active',role:'member'}]);
    assert.equal(linked.approver.user_id,invited.id);
    assert.equal(linked.approver.can_approve,true);
    assert.equal(linked.approver.invitation,'member');

    const workflow=await api('/v1/workflows',requester.key,{name:workflowTitle,slug:'qa-first-use-inventory',
      steps:[{kind:'transform',id:'count',language:'javascript',expression:'return 17;'}]});
    const schedule=await api('/v1/schedules',requester.key,{workflow_id:workflow.id,cron:'0 8 1 1 *',
      timezone:'UTC',execution_mode:'dev',input:{}});
    const readApproval = async () => {
      const [owner, nominee] = await Promise.all([
        findAttention(requester.key, workflow.id), findAttention(joined.api_key, workflow.id),
      ]);
      return { owner, nominee };
    };
    const initial = await readApproval();
    row.approval = { workflow: workflow.id, schedule: schedule.id, initial, ...initial };
    if (!initial.owner || !initial.nominee) {
      // The released Engine caches tenant attention facts for ten seconds.
      await delay(11000);
      Object.assign(row.approval, await readApproval());
    }
    assert.equal(row.approval.owner?.waiting_on?.user_id,invited.id);
    assert.equal(row.approval.owner?.id,row.approval.nominee?.id);
    row.approval.notificationInbox={};
    for(const [actor,key] of [['requester',requester.key],['nominee',joined.api_key]]){
      const r=await fetch(base+'/v1/notifications/inbox',{headers:{authorization:'Bearer '+key}});
      const data=await r.json();
      row.approval.notificationInbox[actor]={http:r.status,
        matching:(data.items??[]).filter(item=>item.resource_id===workflow.id)
          .map(({id,event_type,read})=>({id,event_type,read}))};
    }
    row.approval.ownerCard=await visibleAttention(person, row.approval.owner.id);
    row.approval.nomineeCard=await visibleAttention(nominee, row.approval.nominee.id);
    await screenshot(nominee,'nominee-approval-attention');
    row.audit=(await audit()).filter(x=>!baselineIds.has(x.id)&&(/setup|invite|approv/.test(x.action)))
      .map(({action,actor_id,resource_id,metadata})=>({action,actor_id,resource_id,source:metadata?.source}));
    assert.ok(row.audit.some(x=>x.action==='user.invited'&&x.actor_id===boot.user_id));
    assert.ok(row.audit.some(x=>x.action==='user_invite.redeemed'));
    assert.ok(row.audit.some(x=>x.action==='user.setup_updated'&&x.resource_id===requester.id&&x.actor_id===null));
    assert.equal(row.audit.filter(x=>x.action==='user.setup_updated'&&x.actor_id===requester.id).length,
      row.beforeAdmin.audit.filter(action=>action==='user.setup_updated').length);
  });
}catch(error){
  report.fixtureError=String(error.message).split('\n')[0];
  save();
  process.exitCode=1;
}finally{
  await browser?.close();
  if(sink&&sink.exitCode===null){sink.kill();await new Promise(resolve=>sink.once('exit',resolve));}
}
