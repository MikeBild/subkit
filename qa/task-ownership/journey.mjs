import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';


const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const outcomes = [];
const report = {release: process.env.QA_RELEASE_TAG, fixture: 'Scripted loopback OpenAI-compatible provider, provisioned synthetic accounts, no task state seeded', cases: outcomes, http: []};
async function api(path, key, method = 'GET', body, expected = 200) {
  const response = await fetch(new URL(path, base), {
    method,
    headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => null);
  report.http.push({method, path, status: response.status, code: data?.code});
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
const tasks = '/v1/tasks';
const definition = (name, doneWhen = 'Record the initial stock count.') => {
  const goal = 'Review the synthetic stock count.';
  return {name, goal, done_when: doneWhen, environment: 'dev',
    plan: {title: name, goal, cancelled: false, completion_step_id: null, steps: [{
      id: 'stock-count', label: 'Review stock count',
      criterion: {kind: 'assessment', description: doneWhen, result: null},
      depends_on: [], evidence_ids: [], note: null, progress: 'open', next_action: null,
    }]},
    bindings: {workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false},
  };
};
const issueKey = async (actor, name) => (await api('/v1/identity/api-keys', boot.api_key, 'POST', {
  owner_kind: 'user', owner_id: actor.id, name, expires_at: new Date(Date.now() + 1200000).toISOString(),
}, 201)).data.plaintext_key;
const create = async (actor, fixture) => (await api(tasks, actor.key, 'POST', fixture, 201)).data;
const reopen = async (actor, task) => (await api(tasks + '/' + task.id, actor.key)).data;
const summary = task => ({id: task.id, revision: task.revision, criterion: task.done_when,
  stepCriterion: task.plan.steps[0].criterion.description});

async function check(id, expected, run) {
  const row = {id, expected, observed: {}, result: 'inconclusive'};
  outcomes.push(row);
  try {
    await run(row.observed);
    row.result = 'passed';
  } catch (error) {
    row.interruption = String(error.message).split('\n').slice(0, 15).join('\n');
  }
}

async function longCadence(owner, admin) {
  await check('task-owner-rejects-too-close-start-times-without-changing-schedule',
    'Reject a cron edit with a ten-minute gap even when that gap occurs after more than 120 longer intervals. Keep the original schedule and revision.', async observed => {
      const now = new Date();
      const month = now.getUTCMonth() + 1;
      const firstDay = new Date(Date.UTC(now.getUTCFullYear(), month, 1));
      const days = [1, 3, 5, 6];
      const hours = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 23];
      const minutes = [0, 16, 32, 50];
      const cron = `${minutes.join(',')} ${hours.join(',')} ${days.join(',')} ${firstDay.getUTCMonth()+1} *`;
      const schedule = {...definition('Irregular stock schedule'), schedule_timezone: 'Etc/UTC'};
      const original = {...schedule, schedule_cron: '0 17 * * *'};
      const created = await create(owner, original);
      const instants = days.flatMap(day => hours.flatMap(hour => minutes.map(minute =>
        Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth(), day, hour, minute))));
      const gaps = instants.slice(1).map((date, i) => (date - instants[i]) / 60000);
      const firstShortGap = gaps.findIndex(gap => gap < 15);
      observed.calendar = {cron, timezone: schedule.schedule_timezone,
        firstSampleMinimumMinutes: Math.min(...gaps.slice(0, 120)), intervalsBeforeFirstShortGap: firstShortGap,
        from: new Date(instants[firstShortGap]).toISOString(), to: new Date(instants[firstShortGap+1]).toISOString(),
        shortGapMinutes: gaps[firstShortGap]};
      assert.equal(firstShortGap, 143);
      assert.equal(gaps[firstShortGap], 10);
      const response = await api(tasks+'/'+created.id, owner.key, 'PUT',
        {...schedule, schedule_cron: cron, expected_revision: created.revision}, null);
      observed.save = {status: response.http, code: response.data?.code};
      const readback = await reopen(admin, created);
      observed.readback = {id: readback.id, revision: readback.revision, cron: readback.schedule_cron,
        timezone: readback.schedule_timezone, nextStart: readback.next_start_at};
      if (response.http === 200 && readback.revision === created.revision + 1 && readback.schedule_cron === cron) {
        const {chromium} = await import('playwright');
        const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE});
        try {
          const page = await browser.newPage({locale:'en-US',viewport:{width:1440,height:950}});
          await page.goto(base.href);
          await page.getByTestId('auth-provider-api-key').click();
          const field = page.locator('input[name=api_key]');
          await field.fill(admin.key);
          await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
          await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
          const skip = page.getByTestId('setup-skip');
          const tasksNav = page.getByTestId('nav-tasks');
          await skip.or(tasksNav).first().waitFor({timeout:12000});
          if (await skip.isVisible()) await skip.click();
          await page.goto(new URL('/cockpit/tasks/'+created.id, base).href);
          await page.getByRole('tab', {name:'Schedule',exact:true}).click({timeout:12000});
          await page.getByTestId('task-schedule-rhythm').waitFor({timeout:12000});
          await page.screenshot({path:'evidence/accepted-short-gap-schedule.png'});
        } catch (error) {
          observed.capture = String(error.message).split('\n')[0];
        } finally {
          await browser.close();
        }
      }
      assert.equal(response.http, 400);
      assert.equal(readback.revision, created.revision);
      assert.equal(readback.schedule_cron, original.schedule_cron);
    });
}

async function timeBoundaries(owner, admin) {
  await check('task-owner-rejects-too-close-start-times-without-changing-schedule',
    'A cron edit with a ten-minute gap across midnight is rejected. The stored schedule and revision remain unchanged. A valid replacement then persists.', async observed => {
      const normal = {...definition('Handovers around midnight'), schedule_timezone: 'Etc/UTC'};
      const original = {...normal, schedule_cron: '0 17 * * *'};
      const created = await create(owner, original);
      const path = tasks + '/' + created.id;
      const change = (cron, revision) => api(path, owner.key, 'PUT',
        {...normal, schedule_cron: cron, expected_revision: revision}, null);
      const refused = await change('0,50 0,23 * * *', created.revision);
      const unchanged = await reopen(admin, created);
      observed.refusal = {status: refused.http, code: refused.data?.code, detail: refused.data?.details?.code};
      observed.unchanged = {cron: unchanged.schedule_cron, revision: unchanged.revision};
      assert.equal(refused.http, 400);
      assert.deepEqual(observed.unchanged, {cron: original.schedule_cron, revision: created.revision});
      const revised = await change('0,15 8 * * *', unchanged.revision);
      assert.equal(revised.http, 200);
      const reopened = await reopen(admin, created);
      const history = (await api(path + '/runs', admin.key)).data;
      observed.recovered = {cron: reopened.schedule_cron, revision: reopened.revision, runs: history.total};
      assert.deepEqual(observed.recovered, {cron: '0,15 8 * * *', revision: created.revision + 1, runs: 0});
    });
  await check('task-run-without-result-fails-at-real-time-limit',
    'A no-progress run with no result and spare rounds expires at its actual five-minute deadline. A separate operator sees a failed run with deadline_exceeded.', async observed => {
      const task = await create(owner, {...definition('QA without result'), max_turns: 20, run_deadline_minutes: 5});
      const run = (await api(tasks + '/' + task.id + '/runs', owner.key, 'POST', undefined, 201)).data;
      const path = '/v1/task-runs/' + run.id;
      observed.start = {id: run.id, deadline: run.deadline_at, created: run.created_at};
      assert.equal(Date.parse(run.deadline_at) - Date.parse(run.created_at), 300000);
      const waitUntil = Date.parse(run.deadline_at) + 90000;
      let detail;
      do {
        detail = (await api(path, admin.key)).data;
        if (detail.waiting_reason === 'no_progress' && !observed.waiting) {
          observed.waiting = {state: detail.state, turns: detail.turns_used, reason: detail.waiting_reason};
        }
        if (detail.ended_at || detail.state === 'result_ready') break;
        await delay(5000);
      } while (Date.now() <= waitUntil);
      const history = (await api(tasks + '/' + task.id + '/runs', admin.key)).data;
      observed.final = {state: detail.state, code: detail.failure_code, turns: detail.turns_used,
        ended: detail.ended_at, resultReady: detail.result_ready_at, runs: history.items.map(item => item.id)};
      assert.equal(observed.waiting?.state, 'waiting');
      assert.equal(detail.state, 'failed');
      assert.equal(detail.failure_code, 'deadline_exceeded');
      assert.ok(detail.turns_used < task.max_turns);
      assert.ok(Date.parse(detail.ended_at) >= Date.parse(run.deadline_at));
      assert.equal(detail.result_ready_at, null);
      assert.deepEqual(observed.final.runs, [run.id]);
    });
}

async function runBoundaries(owner, admin) {
  const history = async task => (await api(tasks + '/' + task.id + '/runs', admin.key)).data;
  const start = (task, actor) => api(tasks + '/' + task.id + '/runs', actor.key, 'POST', undefined, null);
  async function result(run) {
    const deadline = Date.now() + 35000;
    let detail;
    do {
      detail = (await api('/v1/task-runs/' + run.id, admin.key)).data;
      if (detail.state === 'result_ready') break;
      await delay(750);
    } while (Date.now() < deadline);
    const conversation = (await api('/v1/conversations/' + detail.conversation_id, admin.key)).data;
    const marker = conversation.messages
      .filter(message => message.role === 'assistant')
      .flatMap(message => message.parts ?? [])
      .some(part => part.type === 'text' && /QA_TOTAL=5.*2\+3=5/.test(part.text ?? ''));
    return {id: detail.id, state: detail.state, marker};
  }
  if (process.env.QA_TASK_RUN_BOUNDARIES === 'review') {
    await check('task-reviewer-cannot-send-paused-result-for-rework',
      'While the task is paused, browser-authenticated rework is refused and the owner still reads the original reviewable run, transcript, and run count.', async observed => {
        const task = await create(owner, definition('Review before rework'));
        const accepted = await start(task, owner);
        assert.equal(accepted.http, 201);
        const run = accepted.data;
        observed.beforePause = await result(run);
        assert.deepEqual(observed.beforePause, {id: run.id, state: 'result_ready', marker: true});
        const taskPath = tasks + '/' + task.id;
        await api(taskPath + '/pause', owner.key, 'POST');
        const paused = await reopen(owner, task);
        observed.pausedAt = paused.paused_at;
        assert.ok(observed.pausedAt);
        const readTranscript = async () => {
          const detail = (await api('/v1/task-runs/' + run.id, owner.key)).data;
          const conversation = (await api('/v1/conversations/' + detail.conversation_id, owner.key)).data;
          return {id: detail.id, state: detail.state,
            messages: conversation.messages.map(message => message.id),
            count: (await api(taskPath + '/runs', owner.key)).data.total};
        };
        observed.before = await readTranscript();
        const {chromium} = await import('playwright');
        const browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE});
        try {
          const page = await browser.newPage({locale: 'en-US'});
          await page.goto(base.href);
          await page.getByTestId('auth-provider-api-key').click();
          const field = page.locator('input[name=api_key]');
          await field.fill(admin.key);
          await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
          await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
          observed.decision = await page.evaluate(async id => {
            const session = await (await fetch('/v1/cockpit/bootstrap')).json();
            if (!session.csrf_token) throw new Error('Missing Cockpit CSRF token');
            const reply = await fetch('/v1/task-runs/' + id + '/reject', {
              method: 'POST', headers: {'x-subkit-csrf': session.csrf_token},
            });
            const data = await reply.json();
            return {status: reply.status, code: data.code};
          }, run.id);
          await page.goto(new URL('/cockpit/tasks/' + task.id, base).href);
          await page.getByText('Review before rework', {exact: true}).first().waitFor({timeout: 7500})
            .then(() => page.screenshot({path: 'evidence/paused-task-review.png'})).catch(() => {});
        } finally {
          await browser.close();
        }
        observed.after = await readTranscript();
        assert.equal(observed.decision.status, 409);
        assert.equal(observed.before.state, 'result_ready');
        assert.deepEqual(observed.after, observed.before);
      });
    return;
  }
  await check('task-owner-pauses-before-manual-start-and-resumes',
    'A paused task refuses manual start and records no run. After resume the new run gives the administrator an independently readable result for review.', async observed => {
      const task = await create(owner, definition('Dispatch after deliberate resume'));
      const path = tasks + '/' + task.id;
      const paused = await api(path + '/pause', owner.key, 'POST');
      const denied = await start(task, owner);
      observed.paused = {lifecycle: paused.data.lifecycle, status: denied.http, code: denied.data?.code,
        history: (await history(task)).total};
      assert.equal(observed.paused.status, 409);
      assert.equal(observed.paused.history, 0);
      const resumed = await api(path + '/resume', owner.key, 'POST');
      observed.resumed = {lifecycle: resumed.data.lifecycle};
      const accepted = await start(task, owner);
      assert.equal(accepted.http, 201);
      observed.run = await result(accepted.data);
      observed.finalCount = (await history(task)).total;
      assert.deepEqual(observed.run, {id: accepted.data.id, state: 'result_ready', marker: true});
      assert.equal(observed.finalCount, 1);
    });
  await check('task-owner-and-admin-cannot-double-start-open-task',
    'The owner and administrator dispatch the same task concurrently. One request starts a new run, the other is refused, and the sole run reaches review.', async observed => {
      const task = await create(owner, definition('One shared dispatch'));
      const responses = await Promise.all([start(task, owner), start(task, admin)]);
      observed.starts = responses.map(response => ({status: response.http, code: response.data?.code}));
      assert.deepEqual(observed.starts.map(response => response.status).sort(), [201, 409]);
      const accepted = responses.find(response => response.http === 201).data;
      observed.run = await result(accepted);
      const saved = await history(task);
      observed.history = {count: saved.total, ids: saved.items.map(run => run.id)};
      assert.deepEqual(observed.run, {id: accepted.id, state: 'result_ready', marker: true});
      assert.deepEqual(observed.history, {count: 1, ids: [accepted.id]});
    });
}

try {
  const owner = await account('stock-planner', 'member');
  const peer = await account('shift-planner', 'member');
  const admin = await account('stock-admin', 'admin');
  if (process.env.QA_TASK_RUN_BOUNDARIES === 'cadence') {
    await longCadence(owner, admin);
  } else if (process.env.QA_TASK_RUN_BOUNDARIES === 'time') {
    await timeBoundaries(owner, admin);
  } else if (process.env.QA_TASK_RUN_BOUNDARIES) {
    await runBoundaries(owner, admin);
  } else {
    await check('task-owner-keeps-created-task-private-to-member-peers',
      'The owner and admin reopen the private task. Another member can reopen their own task but cannot list or fetch the private task.', async observed => {
        const privateTask = await create(owner, definition('Private stock review'));
        const ownTask = await create(peer, definition('Other shift stock review'));
        const other = await api(tasks + '/' + privateTask.id, peer.key, 'GET', undefined, null);
        const inventory = (await api(tasks, peer.key)).data.items;
        observed.peer = {direct: other.http, code: other.data?.code,
          listsTarget: inventory.some(task => task.id === privateTask.id),
          listsOwnTask: inventory.some(task => task.id === ownTask.id), own: (await reopen(peer, ownTask)).id};
        observed.owner = summary(await reopen(owner, privateTask));
        observed.admin = summary(await reopen(admin, privateTask));
        assert.equal(observed.peer.direct, 404);
        assert.equal(observed.peer.listsTarget, false);
        assert.equal(observed.peer.listsOwnTask, true);
        assert.equal(observed.peer.own, ownTask.id);
        assert.deepEqual(observed.admin, observed.owner);
        assert.equal(observed.owner.id, privateTask.id);
      });
    await check('task-enduser-cannot-create-until-member-role',
      'The built-in enduser cannot create a task. As a member the same person can create it, and an administrator independently reads the same persisted definition.', async observed => {
        const actor = await account('stock-enduser', 'enduser');
        const input = definition('Role-gated stock review');
        const denied = await api(tasks, actor.key, 'POST', input, null);
        observed.before = {status: denied.http, code: denied.data?.code};
        const changed = await api('/v1/identity/users/' + actor.id, boot.api_key, 'PATCH', {role: 'member'});
        observed.change = {status: changed.http, role: changed.data.role};
        const member = {...actor, key: await issueKey(actor, 'Promoted stock planner')};
        const created = await create(member, input);
        observed.member = summary(await reopen(member, created));
        observed.admin = summary(await reopen(admin, created));
        assert.equal(observed.before.status, 403);
        assert.equal(observed.change.role, 'member');
        assert.deepEqual(observed.member, observed.admin);
        assert.equal(observed.member.criterion, input.done_when);
      });
    await check('task-planner-recovers-from-concurrent-edit-without-overwriting-criterion',
      'A stale full-definition save returns 409 and preserves the other editor’s criterion and revision. Reloading allows the owner to save the revised criterion with a new revision.', async observed => {
        const name = 'Shared editing stock review';
        const task = await create(owner, definition(name));
        const original = await reopen(owner, task);
        const path = tasks + '/' + task.id;
        const save = (actor, revision, criterion) => api(path, actor.key, 'PUT',
          {...definition(name, criterion), expected_revision: revision}, null);
        const first = await save(admin, original.revision, 'Verify the supervisor count.');
        assert.equal(first.http, 200);
        const stale = await save(owner, original.revision, 'Verify the handover count.');
        observed.stale = {status: stale.http, code: stale.data?.code};
        observed.intermediate = summary(await reopen(owner, task));
        assert.deepEqual(observed.stale, {status: 409, code: 'task_revision_conflict'});
        assert.equal(observed.intermediate.revision, original.revision + 1);
        assert.equal(observed.intermediate.criterion, 'Verify the supervisor count.');
        const saved = await save(owner, observed.intermediate.revision, 'Reconcile supervisor and handover counts.');
        assert.equal(saved.http, 200);
        observed.final = summary(await reopen(admin, task));
        assert.equal(observed.final.revision, original.revision + 2);
        assert.equal(observed.final.criterion, 'Reconcile supervisor and handover counts.');
        assert.equal(observed.final.stepCriterion, observed.final.criterion);
      });
  }
} finally {
  writeFileSync('evidence/result.json', JSON.stringify(report, null, 2) + '\n');
}
if (outcomes.some(row => row.result !== 'passed')) process.exitCode = 1;
