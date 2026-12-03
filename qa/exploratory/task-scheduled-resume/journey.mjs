import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import { PIN } from '../../release-pin.mjs';
const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.QA_PLAYWRIGHT_MODULE).href : 'playwright');

const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report={release:PIN.tag,fixture:'Scripted loopback OpenAI-compatible provider',cases:outcomes};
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
  token: process.env.QA_FIRST_BOOTSTRAP, admin_email: 'qa-bootstrap@example.test',
  tenant_name: 'Synthetic task QA', llm_provider: 'mock', llm_api_key: 'mock',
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
const operatorKey = (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
  owner_kind: 'user', owner_id: boot.user_id, name: 'Disposable provider operator',
}, 201)).data.plaintext_key;
const set = (path, value, query = '') => api('/v1/settings/' + path + query, operatorKey, 'PUT', {value});
await set('llm.providers.openai.base_url', process.env.QA_FIXTURE_ORIGIN + '/v1');
await set('llm.providers.openai.api_key', 'synthetic-offline');
await set('llm.provider', 'openai');
const tenant = '?tenant=' + boot.tenant_id;
await set('llm.model', 'gpt-4.1-mini', tenant);
await set('llm.provider', 'openai', tenant);
await set('llm.api_key', 'synthetic-offline', tenant);
const { data: settings } = await api('/v1/settings', operatorKey);
for (let i = 0; i < 60; i++) {
  const log = readFileSync('engine.log', 'utf8');
  if (log.split('\n').some(line => {
    try { const row = JSON.parse(line); return row.action === 'revision.applied' && row.revision === settings.active_revision; }
    catch { return false; }
  })) break;
  assert.ok(i < 59, 'provider settings not active');
  await new Promise(resolve => setTimeout(resolve, 300));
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
const save=()=>writeFileSync(process.env.QA_FIRST_OUTPUT + '/observations.json',JSON.stringify(report,null,2)+'\n');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:process.env.QA_FIRST_OUTPUT + '/'+name+'.png',animations:'disabled',mask:[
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
  const name='Scheduling '+label;
  const created=(await api('/v1/tasks',planner.key,'POST',{name,goal,done_when:expected,
    plan:{title:name,goal,steps:[{id:'review-ledger',label:'Review the inventory ledger',
      criterion:{kind:'assessment',description:expected,result:null},depends_on:[],evidence_ids:[],
      note:null,progress:'open',next_action:null}],cancelled:false,completion_step_id:null},
    bindings:{workflow_ids:[],connector_ids:[],skill_slugs:[],web_search:false},environment:'dev',
    max_turns:1,run_deadline_minutes:60,...options},201)).data;
  const path='/v1/tasks/'+created.id;
  assert.equal((await api(path,planner.key)).data.max_turns,1);
  await page.goto(base.origin+'/cockpit/tasks/'+created.id);
  await test(page,'detail-tasks').waitFor();
  return path;
}
async function goal(id,work) {
  const row={id,status:'inconclusive'};
  outcomes.push(row);
  try {await work(row);row.status='passed';}
  catch(error){
    row.diagnostic=String(error.message).replaceAll(base.origin,'[loopback]').replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,1100);
    process.exitCode=1;
  } finally {save();}
}
async function action(page, path, actionName, control, status) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === path + '/' + actionName),
    control.click(),
  ]);
  assert.equal(response.status(), status);
  return {at: new Date().toISOString(), http: response.status()};
}
const fetchRows = async path => (await api(path, planner.key)).data.items;
const state = async path => ({
  task: (await api(path, planner.key)).data,
  grants: await fetchRows(path + '/grants'),
  runs: await fetchRows(path + '/runs'),
  occurrences: await fetchRows(path + '/schedule-occurrences'),
});
async function allow(page, path) {
  await test(page, 'task-strip-allow').click();
  return action(page, path, 'grants', test(page, 'task-grant-confirm'), 201);
}
async function result(page, path, due) {
  const run = await waitRun(path, undefined, 160000);
  assert.equal(run.state, 'result_ready');
  assert.equal(run.trigger, 'once');
  assert.equal(run.task_id, path.split('/').at(-1));
  const persisted = (await api('/v1/conversations/' + run.conversation_id, planner.key)).data;
  const text = persisted.messages.filter(message => message.role === 'assistant')
    .flatMap(message => message.parts).find(part => part.type === 'text' && /QA_TOTAL=5/.test(part.text))?.text;
  assert.match(text ?? '', /QA_TOTAL=5.*2\+3=5/);
  let occurrence;
  for (let i = 0; i < 30; i++) {
    occurrence = (await fetchRows(path + '/schedule-occurrences')).find(item => item.task_run_id === run.id);
    if (occurrence) break;
    await pause(500);
  }
  assert.equal(occurrence?.state, 'ran');
  assert.ok(Date.parse(occurrence.started_at) >= +due);
  await page.goto(base.origin + '/cockpit/tasks/' + run.task_id);
  const review = test(page, 'task-review-section-results');
  await review.waitFor();
  const visible = await review.innerText();
  assert.match(visible, /QA_TOTAL=5/);
  return {run, text, visible, occurrence, readAt: new Date().toISOString()};
}
try {
  const context = await browser.newContext({locale:'en-US', timezoneId:'Europe/Berlin', viewport:{width:1440,height:960}});
  const page = await signIn(context, planner);
  await goal('due-while-paused-or-unapproved-then-automatic-catch-up', async row => {
    const due = new Date(Date.now() + 95000);
    row.due = due.toISOString();
    const opts = {schedule_run_at: row.due};
    const control = await task(page, 'control with result', true, opts);
    row.control = {path: control, allow: await allow(page, control)};
    const held = await task(page, 'held with result', true, opts);
    row.held = {path: held};
    const paused = await task(page, 'paused with result', true, opts);
    row.paused = {path: paused, allow: await allow(page, paused)};
    await test(page, 'task-menu').click();
    row.paused.pause = await action(page, paused, 'pause', test(page, 'task-menu-pause'), 200);
    row.paused.before = await state(paused);
    assert.ok(row.paused.before.task.paused_at);
    assert.equal(row.paused.before.task.grant_live, true);
    assert.ok(Date.now() < +due);
    await test(page, 'task-strip-resume').waitFor();
    await shot(page,'paused-before-due');
    save();
    row.control.result = await result(page, control, due);
    row.control.after = await state(control);
    await shot(page, 'on-time-control-result');
    for (let i = 0; i < 55; i++) {
      row.held.atDue = await state(held);
      if (row.held.atDue.occurrences.some(item => item.reason_code === 'grant_required')) break;
      await pause(500);
    }
    row.observedDueAt = new Date().toISOString();
    row.paused.atDue = await state(paused);
    assert.ok(row.held.atDue.occurrences.some(item => item.state === 'held' && item.reason_code === 'grant_required'));
    assert.equal(row.held.atDue.runs.length, 0);
    assert.equal(row.paused.atDue.runs.length, 0);
    assert.ok(row.paused.atDue.task.paused_at);
    assert.equal(row.paused.atDue.task.grant_live, true);
    save();
    await page.goto(base.origin + '/cockpit/tasks/' + paused.split('/').at(-1));
    row.paused.resume = await action(page, paused, 'resume', test(page,'task-strip-resume'), 200);
    row.paused.result = await result(page, paused, due);
    row.paused.after = await state(paused);
    assert.equal(row.paused.after.task.paused_at, null);
    assert.equal(row.paused.after.grants[0].id, row.paused.before.grants[0].id);
    assert.equal(row.paused.after.grants[0].revoked_at, null);
    await shot(page,'resumed-automatic-result');
    await page.goto(base.origin + '/cockpit/tasks/' + held.split('/').at(-1));
    await test(page,'task-strip-allow').waitFor();
    await shot(page,'held-until-allowed');
    row.held.allow = await allow(page, held);
    row.held.result = await result(page, held, due);
    row.held.after = await state(held);
    await shot(page,'allowed-automatic-result');
    for (const item of [row.control, row.paused, row.held]) {
      assert.equal(item.after.runs.length, 1);
      assert.equal(item.after.task.next_start_at, null);
    }
    assert.equal(new Set([row.control, row.paused, row.held].map(item => item.result.run.conversation_id)).size, 3);
  });
} finally {
  await browser.close();
  save();
}
