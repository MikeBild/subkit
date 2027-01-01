import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {openTaskControls} from '../lib/cockpit-screens.mjs';
import {localAgentProvider} from '../lib/create-agent-from-chat.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={release:process.env.QA_RELEASE_TAG,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + path.replace(/[a-f0-9-]{36}/g, '<id>') + ' ' + (data?.code ?? ''));
  return {http: response.status, data};
}
const boot = (await api('/v1/bootstrap/complete', null, 'POST', {
  token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', ...localAgentProvider(process.env.QA_OPENAI_URL),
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
const planner=await account('qa-round-operator','member');
const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
const test = (page, id) => page.getByTestId(id).filter({visible:true}).first();
const goalField = page => page.locator('#task-form-goal').filter({visible:true}).first();
const outputField = page => page.locator('#task-form-done-when').filter({visible:true}).first();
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
  report.roles[actor.role] = session.permissions;
  for (const permission of ['task:read','task:write','task:run','task_run:read','task_run:abort']) {
    assert.ok(session.permissions.includes(permission), actor.role+' lacks '+permission);
  }
  return page;
}
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:'evidence/'+name+'.png',animations:'disabled',mask:[
  page.locator('input[name=api_key], [data-sensitive=true]'),page.getByText(/@example\.test/).filter({visible:true}),
]});
async function waitRun(path, different, timeout=50000) {
  const deadline=Date.now()+timeout;
  do {
    const {data}=await api(path+'/runs',planner.key);
    const current=data.items.find(row=>row.id!==different);
    if(current&&!['queued','running','sleeping'].includes(current.state))return current;
    await pause(750);
  } while(Date.now()<deadline);
  throw Error('No terminal or waiting task run within the observation window');
}
const brief=run=>({id:run.id,state:run.state,turns_used:run.turns_used,trigger:run.trigger,failure_code:run.failure_code,waiting_reason:run.waiting_reason});
async function start(page,path,control='task-start') {
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/runs'),
    test(page,control).click(),
  ]);
  assert.ok([200,201,202].includes(response.status()),'Start returned HTTP '+response.status());
  return response.status();
}
async function task(page,label,hasResult,options={}) {
  const goal='QA '+label+' | 1. Read lines A=2 and B=3. 2. Add them. 3. Return the labeled total.';
  const expected=hasResult?'The visible result contains QA_TOTAL=5 and calculation 2+3.':'The result contains a verified labeled total.';
  const name='Round budget '+label;
  const created=(await api('/v1/tasks',planner.key,'POST',{name,goal,done_when:expected,
    plan:{title:name,goal,steps:[{id:'review-ledger',label:'Review the inventory ledger',
      criterion:{kind:'assessment',description:expected,result:null},depends_on:[],evidence_ids:[],
      note:null,progress:'open',next_action:null}],cancelled:false,completion_step_id:null},
    bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false},environment:'dev',
    max_turns:1,run_deadline_minutes:60,...options},201)).data;
  const path='/v1/tasks/'+created.id;
  assert.equal((await api(path,planner.key)).data.max_turns,1);
  await page.goto(base.origin+'/cockpit/tasks/'+created.id);
  await openTaskControls(page);
  return path;
}
async function goal(id,work) {
  const row={id,status:'inconclusive'};
  outcomes.push(row);
  try {await work(row);if(row.status==='inconclusive')row.status='passed';}
  catch(error){
    row.diagnostic=String(error.message).replaceAll(base.origin,'[loopback]').replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,1100);
    process.exitCode=1;
  } finally {save();}
}
try {
  const context=await browser.newContext({locale:'en-US',timezoneId:'UTC',viewport:{width:1440,height:960}});
  const page=await signIn(context,planner);
  await goal('round-limit-result-is-reviewable',async row=>{
    const path=await task(page,'with result',true);
    row.start_http=await start(page,path);
    const result=await waitRun(path);
    const detail=(await api('/v1/task-runs/'+result.id,planner.key)).data;
    row.run=brief(detail.run??detail);
    const conversation=(await api('/v1/conversations/'+result.conversation_id,planner.key)).data;
    row.result_text=(conversation.messages??[]).filter(x=>x.role==='assistant').flatMap(x=>x.parts??[])
      .filter(x=>x.type==='text').map(x=>x.text).find(x=>x?.includes('QA_TOTAL=5'))??null;
    assert.equal(row.run.turns_used,1);
    assert.equal(row.run.state,'result_ready');
    assert.match(row.result_text??'',/QA_TOTAL=5.*2\+3=5/);
    row.visible_controls={accept:await test(page,'task-review-section-accept').waitFor().then(()=>true),
      needs_more_work:await test(page,'task-review-section-reject').isVisible()};
    row.visible_result=await test(page,'task-review-section-results').innerText();
    assert.match(row.visible_result,/QA_TOTAL=5/);
    assert.equal(row.visible_controls.needs_more_work,true);
    await shot(page,'result-awaiting-review');
  });
  await goal('round-limit-without-result-can-start-again',async row=>{
    const path=await task(page,'without result',false);
    row.start_http=await start(page,path);
    const first=await waitRun(path);
    row.first=brief(first);
    assert.deepEqual([first.turns_used,first.state,first.failure_code],[1,'failed','turn_limit_reached']);
    const limitText=page.getByText(/round limit|used all its rounds/i).filter({visible:true}).first();
    await limitText.waitFor();
    row.visible_reason=await limitText.innerText();
    row.start_again_label=await test(page,'task-failed-retry').innerText();
    await shot(page,'round-limit-start-again');
    row.restart_http=await start(page,path,'task-failed-retry');
    row.second=brief(await waitRun(path,first.id));
    const history=(await api(path+'/runs',planner.key)).data.items;
    row.history=history.map(brief);
    assert.equal(row.second.trigger,'manual');
    assert.ok(history.some(r=>r.id===first.id&&r.state==='failed'));
    assert.notEqual(row.second.id,first.id);
    await shot(page,'round-limit-two-attempts');
  });
  let dueRun;
  await goal('daily-due-run-does-not-wait-for-previous-result',async row=>{
    const due=new Date(Math.ceil((Date.now()+65000)/60000)*60000);
    row.due_at=due.toISOString();
    const cron=due.getUTCMinutes()+' '+due.getUTCHours()+' * * *';
    const path=await task(page,'daily with result',true,{schedule_cron:cron,schedule_timezone:'UTC'});
    const schedule=(await api(path,planner.key)).data;
    assert.equal(schedule.schedule_cron,cron);
    assert.equal(schedule.schedule_timezone,'UTC');
    await test(page,'task-strip-allow').click();
    const [granted]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path+'/grants'),
      test(page,'task-grant-confirm').click(),
    ]);
    row.grant_http=granted.status();
    assert.equal(granted.status(),201);
    row.start_http=await start(page,path);
    const prior=await waitRun(path);
    row.prior=brief(prior);
    assert.equal(prior.trigger,'manual');
    assert.equal(prior.state,'result_ready');
    assert.ok(Date.now()<due.getTime(),'manual result reached review before the due time');
    await test(page,'task-review-section').waitFor();
    await shot(page,'daily-unresolved-before-due');
    save();
    const next=await waitRun(path,prior.id,230000);
    row.next=brief(next);
    assert.equal(next.trigger,'cron');
    assert.equal(next.state,'result_ready');
    const old=(await api('/v1/task-runs/'+prior.id,planner.key)).data;
    row.prior_after_due=brief(old.run??old);
    assert.equal(row.prior_after_due.state,'result_ready');
    const history=(await api(path+'/schedule-occurrences',planner.key)).data;
    row.occurrence=history.items.find(item=>item.task_run_id===next.id);
    assert.ok(row.occurrence,'Native schedule receipt links the next task run');
    dueRun={path,next:brief(next),occurrence:row.occurrence};
  });
  await goal('schedule-history-opens-linked-run',async row=>{
    assert.ok(dueRun,'Scheduled run prerequisite was not observed');
    row.linked_run=dueRun.next;
    row.occurrence=dueRun.occurrence;
    await page.getByRole('tab',{name:'Schedule',exact:true}).click();
    const section=test(page,'schedule-history');
    await section.getByText(/^(Ran|On time|Ran late)$/).first().waitFor();
    row.visible_schedule_history=await section.innerText();
    const open=section.getByRole('button',{name:'Open the run',exact:true})
      .or(section.getByRole('link',{name:'Open the run',exact:true}));
    row.open_run_control=await open.count();
    await shot(page,'daily-next-run-in-schedule');
    if(row.open_run_control===1){
      const control=open.first();
      const href=await control.getAttribute('href');
      if(href?.includes(dueRun.next.id)){
        await control.click();
        await page.waitForURL(url=>url.href.includes(dueRun.next.id));
        row.opened_linked_run=true;
      }else{
        const expectedPath='/v1/task-runs/'+dueRun.next.id;
        const [response]=await Promise.all([
          page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===expectedPath),
          control.click(),
        ]);
        row.opened_linked_run=response.ok();
      }
      assert.equal(row.opened_linked_run,true);
      return;
    }
    await page.getByRole('tab',{name:'Runs',exact:true}).click();
    const runs=test(page,'task-runs');
    await runs.getByText(/on schedule/i).first().waitFor();
    row.runs_tab_visible=true;
    await shot(page,'daily-runs-tab');
    if(row.open_run_control===0){
      row.status='failed';
      row.issue='https://github.com/MikeBild/subkit/issues/550';
    }else{
      throw new Error('Multiple Open the run controls for a single observed occurrence');
    }
  });
} finally {
  await browser.close();
  save();
}
