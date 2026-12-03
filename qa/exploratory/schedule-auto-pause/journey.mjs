import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PIN } from '../../release-pin.mjs';

const root = process.env.QA_RUNTIME;
const origin = readFileSync(root + '/origin', 'utf8').trim();
assert.equal(new URL(origin).hostname, '127.0.0.1');
const key = readFileSync(root + '/key', 'utf8').trim();
const expiryCase = process.argv.includes('--expiry');
const criticalNotificationCase = process.argv.includes('--critical-notification');
const output = root + (expiryCase ? '/expiry.jsonl' : '/journey.jsonl');
const record = (event, data = {}) => {
  const at = new Date().toISOString();
  appendFileSync(output, JSON.stringify({ event, at, ...data }) + '\n');
  if (criticalNotificationCase && ['created', 'execution-receipt', 'auto-pause-readback',
      'critical-breakthrough-readback', 'critical-breakthrough-incomplete', 'interruption', 'result'].includes(event)) {
    console.log(at, event, data.terminalStreak ?? data.status ?? '');
  }
};
const cron = '* * * * *';
const nextMinute = time => (Math.floor(time / 60000) + 1) * 60000;
class ObservationTimeout extends Error {}

async function api(path, status, method = 'GET', body) {
  const response = await fetch(origin + path, { method, headers: {
    Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
  }, ...(body !== undefined && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
  const payload = await response.json().catch(() => ({}));
  if (response.status !== status) record('unexpected-http', { path, status: response.status, code: payload.code });
  assert.equal(response.status, status, path);
  return payload;
}

async function grant(wid, version, maxRuns, validityMs, environment = 'dev') {
  const preview = await api('/v1/workflows/' + wid + '/versions/' + version + '/authority-preview?environment=' + environment, 200);
  const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium' });
  try {
    const page = await browser.newPage();
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name="api_key"]');
    await field.fill(key);
    const [login] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/v1/identity/login/start'),
      field.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
    ]);
    assert.equal(login.status(), 302, 'Cockpit API key form sign-in');
    await field.waitFor({ state: 'hidden' });
    await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
    const { csrf_token: csrf } = await poll(Date.now() + 15000,
      () => page.evaluate(async () => {
        const response = await fetch('/v1/cockpit/bootstrap', { credentials: 'same-origin' });
        return { http: response.status, ...(response.ok ? { csrf_token: (await response.json()).csrf_token } : {}) };
      }), response => response.http === 200 && Boolean(response.csrf_token),
      'authenticated Cockpit bootstrap after API key login');
    const bounds = preview.suggested_bounds;
    const request = {
      workflow_version_id: version, execution_environment: environment, expected_manifest_digest: preview.digest,
      valid_from: bounds.valid_from,
      valid_until: new Date(Math.min(Date.parse(bounds.valid_until), Date.now() + validityMs)).toISOString(),
      max_runs: maxRuns, start_run: false,
    };
    const { http, authority } = await page.evaluate(async ({ path, csrf, request }) => {
      const response = await fetch(path, { method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-subkit-csrf': csrf }, body: JSON.stringify(request) });
      return { http: response.status, authority: await response.json() };
    }, { path: '/v1/workflows/' + wid + '/execution-authorities', csrf, request });
    record('authority', { http, request, authority });
    assert.equal(http, 201, 'browser authority grant');
    return authority.id ?? authority.authority?.id;
  } finally {
    await browser.close();
  }
}

async function poll(deadline, sample, condition, description) {
  let state;
  while (Date.now() < deadline) {
    state = await sample();
    if (condition(state)) return state;
    await delay(2000);
  }
  record('observation-timeout', { description, last: typeof state?.http === 'number' ? { http: state.http } : state });
  throw new ObservationTimeout(description);
}

async function expiredAuthorityCase() {
  let sid;
  let result = 'inconclusive';
  record('plan', { release: PIN.tag, case: 'next-schedule-hold-expired-authority',
    expectation: 'One due occurrence remains held after real expiry with zero launches; renewed grant permits a genuine scheduled result.' });
  try {
    const workflow = await api('/v1/workflows', 201, 'POST', {
      name: 'QA schedule authority expiry', slug: 'qa-schedule-expiry-' + crypto.randomUUID().slice(0, 8),
      steps: [{ id: 'result', kind: 'transform', language: 'javascript', expression: 'return { checked: true };' }],
    });
    const wid = workflow.id;
    const version = workflow.current_version_id;
    const path = '/v1/workflows/' + wid;
    const rows = async () => (await api('/v1/executions?workflow_id=' + wid + '&limit=20', 200)).items;
    const receipts = async () => (await api(path + '/schedule-occurrences', 200)).items;
    if (Date.now() % 60000 > 26000) await delay(nextMinute(Date.now()) + 1000 - Date.now());
    const original = await grant(wid, version, 3, 17000);
    const old = await api(path + '/execution-authorities/' + original, 200);
    const scheduled = await api('/v1/schedules', 201, 'POST', {
      workflow_id: wid, cron, timezone: 'UTC', execution_mode: 'dev', input: {},
    });
    sid = scheduled.id;
    const due = nextMinute(Date.parse(scheduled.created_at));
    assert.ok(Date.parse(old.valid_until) < due, 'authority deadline must precede first genuine due');
    record('expiry-schedule-created', { scheduled, authority: old, due: new Date(due).toISOString() });
    const held = await poll(due + 80000, async () => ({ rows: await rows(), receipts: await receipts() }),
      state => state.receipts.some(item => item.state === 'held'), 'held occurrence after expiry');
    record('expiry-held', { executionDelta: held.rows.length, ...held });
    assert.equal(held.rows.length, 0);
    const hold = held.receipts.find(item => item.state === 'held');
    assert.equal(hold.schedule_id, sid);
    assert.equal(hold.reason_code, 'execution_authority_unavailable');
    assert.equal(hold.execution_id, null);
    const renewed = await grant(wid, version, 3, 8 * 60 * 1000);
    assert.notEqual(renewed, original);
    const recovered = await poll(Date.now() + 150000, async () => ({ rows: await rows(), receipts: await receipts() }),
      state => state.rows.some(row => row.status === 'succeeded' && state.receipts.some(item => item.execution_id === row.id)),
      'scheduled execution after human renewal');
    assert.equal(recovered.rows.length, 1);
    const execution = recovered.rows[0];
    const detail = await api('/v1/executions/' + execution.id, 200);
    const steps = await api('/v1/executions/' + execution.id + '/steps', 200);
    assert.equal(execution.request_source, 'scheduler');
    assert.equal(execution.execution_authority_id, renewed);
    assert.deepEqual(steps.items[0].output_preview, { checked: true });
    record('expiry-renewed-readback', { executionDelta: recovered.rows.length, renewed, detail, steps, ...recovered });
    result = 'passed';
  } catch (error) {
    result = error instanceof ObservationTimeout ? 'inconclusive' : error instanceof assert.AssertionError ? 'failed' : 'blocked';
    record('interruption', { status: result, type: error.name, reason: error.message.split('\n')[0],
      ...(typeof error.actual === 'number' && { actual_http: error.actual, expected_http: error.expected }) });
    process.exitCode = 1;
  } finally {
    if (sid) record('cleanup-schedule', { deleted: await api('/v1/schedules/' + sid, 200, 'DELETE') });
    record('result', { status: result });
  }
}

async function criticalStream() {
  const abort = new AbortController();
  const frames = [];
  const response = await fetch(origin + '/v1/cockpit/events/stream', {
    headers: { Authorization: 'Bearer ' + key }, signal: abort.signal,
  });
  assert.equal(response.status, 200, 'critical notification Cockpit stream');
  const done = (async () => {
    let buffer = '';
    for await (const chunk of response.body) {
      buffer += new TextDecoder().decode(chunk, { stream: true }).replaceAll('\r\n', '\n');
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const type = frame.match(/^event:\s*(.*)$/m)?.[1];
        const data = frame.match(/^data:\s*(.*)$/m)?.[1];
        if (!type || !data) continue;
        const payload = JSON.parse(data);
        frames.push({ type, received_at: new Date().toISOString(), workflow_id: payload.workflow_id ?? null, schedule_id: payload.schedule_id ?? null,
          attention_id: payload.attention_id ?? null, delivery: payload.delivery ?? null });
      }
    }
  })().catch(error => { if (!abort.signal.aborted) throw error; });
  return { frames, close: async () => { abort.abort(); await done; } };
}

async function autoPauseCase() {
  const duration = 22 * 60 * 1000;
  const prior = process.env.QA_ATTACH_EXISTING === '1'
    ? readFileSync(output, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    : [];
  const existing = prior.find(row => row.event === 'created');
  if (process.env.QA_ATTACH_EXISTING === '1') assert.ok(existing, 'missing original schedule journal');
  let sid;
  let wid;
  let status = 'inconclusive';
  const environment = criticalNotificationCase ? 'prod' : 'dev';
  const today = new Date().getUTCDay() || 7;
  const quietDays = [1, 2, 3, 4, 5, 6, 7].filter(day => day !== today && day !== (today === 1 ? 7 : today - 1));
  const criticalSetup = { notifications: { mode: 'working_hours', from: '09:00', to: '17:00', days: quietDays },
    timezone: 'UTC', critical_breakthrough: true };
  let stream;
  record('plan', {
    release: PIN.tag, case: 'next-schedule-auto-pause-repeated-failure', threshold: 5,
    backoffMinutes: [0, 0, 2, 6], cron, expectation: 'Five matching scheduled business failures, a persisted pause, zero extra executions through the following due time, and a successful scheduled recovery.',
  });
  try {
    if (criticalNotificationCase) {
      const setup = await api('/v1/identity/me/setup', 200, 'PUT', criticalSetup);
      assert.deepEqual({ notifications: setup.notifications, timezone: setup.timezone,
        critical_breakthrough: setup.critical_breakthrough }, criticalSetup);
      const persisted = await api('/v1/identity/me/setup', 200);
      const personal = { notifications: persisted.notifications, timezone: persisted.timezone,
        critical_breakthrough: persisted.critical_breakthrough };
      assert.deepEqual(personal, criticalSetup);
      const viewer = await api('/v1/identity/whoami', 200);
      assert.equal(viewer.kind, 'user');
      record('personal-notification-readback', { personal, registered_user: true });
      stream = await criticalStream();
      await poll(Date.now() + 15000, async () => stream.frames.some(frame => frame.type === 'hello'),
        Boolean, 'critical notification stream hello');
      record('critical-notification-setup', { setup: criticalSetup, stream: 'connected' });
    }
    const workflow = existing?.workflow ?? await api('/v1/workflows', 201, 'POST', {
      name: 'QA scheduled business validation', slug: 'qa-scheduled-validation-' + crypto.randomUUID().slice(0, 8),
      input_schema: { type: 'object', required: ['decision'], properties: { decision: { type: 'string' } } },
      steps: [{ id: 'validate', kind: 'transform', language: 'javascript',
        expression: 'if (input.input.decision !== "approved") throw new Error("QA_ORDER_VALIDATION_DECLINED"); return { accepted: true, reference: "QA-ORDER-001" };' }],
    });
    wid = workflow.id;
    assert.ok(wid && workflow.current_version_id);
    const authorityId = existing?.authorityId ?? await grant(wid, workflow.current_version_id, 12, 30 * 60 * 1000, environment);
    assert.ok(authorityId);
    const executions = async () => (await api('/v1/executions?workflow_id=' + wid + '&limit=50', 200)).items;
    const history = async () => (await api('/v1/workflows/' + wid + '/schedule-occurrences', 200)).items;
    const schedule = async () => (await api('/v1/schedules?workflow_id=' + wid, 200)).schedules.find(row => row.id === sid);
    if (!existing) {
      assert.deepEqual(await executions(), []);
      assert.deepEqual(await history(), []);
    }
    const created = existing?.schedule ?? await api('/v1/schedules', 201, 'POST', {
      workflow_id: wid, cron, timezone: 'UTC', execution_mode: environment, input: { decision: 'declined' },
    });
    sid = created.id;
    record(existing ? 'observer-reattached' : 'created', { schedule: created, authorityId, workflow });
    assert.ok(sid && !created.paused);
    const seen = new Set(prior.filter(row => row.event === 'execution-receipt').map(row => row.execution.id));
    const receiptVersions = new Map(prior.filter(row => row.event === 'occurrence-receipt')
      .map(row => [row.receipt.id, JSON.stringify(row.receipt)]));
    let normalControlObserved = false;
    async function snapshot() {
      const [rows, receipts, state] = await Promise.all([executions(), history(), schedule()]);
      for (const row of rows.slice().reverse()) {
        if (!['failed', 'succeeded'].includes(row.status) || seen.has(row.id)) continue;
        const receipt = receipts.find(item => item.execution_id === row.id);
        if (!receipt || receipt.run_outcome !== row.status) continue;
        const detail = await api('/v1/executions/' + row.id, 200);
        const steps = await api('/v1/executions/' + row.id + '/steps', 200);
        seen.add(row.id);
        record('execution-receipt', { execution: row, detail, steps, receipt, terminalStreak: rows.filter(item => item.status === 'failed').length });
        assert.equal(row.request_source, 'scheduler');
        assert.equal(receipt.schedule_id, sid);
        if (row.status === 'failed') {
          assert.equal(detail.outcome.error_code, 'transform_error');
          assert.equal(steps.items.find(step => step.step_key === 'validate')?.error?.message,
            'QA_ORDER_VALIDATION_DECLINED');
        }
      }
      for (const receipt of receipts) {
        const version = JSON.stringify(receipt);
        if (receiptVersions.get(receipt.id) !== version) {
          record('occurrence-receipt', { receipt });
          receiptVersions.set(receipt.id, version);
        }
      }
      if (criticalNotificationCase && !normalControlObserved && !state?.paused &&
          rows.some(row => row.status === 'failed')) {
        const attention = await api('/v1/attention', 200);
        const item = attention.items.find(row => row.subject?.id === wid && row.class === 'failing');
        const frame = stream.frames.find(row => row.type === 'execution.failed' && row.workflow_id === wid);
        if (item) {
          normalControlObserved = true;
          record('ordinary-attention-control', { attention: { id: item.id, class: item.class,
            reason: item.reason, severity: item.severity, kind: item.kind, environment: item.subject.environment }, frame,
            suppression: 'unobserved: SSE delivery hint is a viewer policy, not a push receipt' });
        }
      }
      return { rows, receipts, state };
    }
    const paused = await poll(Date.now() + duration, snapshot, value => value.state?.paused && value.rows.every(row => seen.has(row.id)), 'automatic pause with terminal receipts');
    record('auto-pause-readback', paused);
    if (criticalNotificationCase) {
      try {
        const attention = await api('/v1/attention', 200);
        const item = attention.items.find(row => row.reason === 'schedule_auto_paused' && row.subject?.id === wid);
        assert.ok(item, 'production paused workflow appears in Needs you');
        const frame = await poll(Date.now() + 35000,
          async () => stream.frames.find(row => row.workflow_id === wid && row.schedule_id === sid &&
            row.type === 'workflow.automation_changed' && Date.parse(row.received_at) >= Date.parse(paused.state.auto_pause?.since)),
          Boolean, 'critical production pause stream frame');
        assert.equal(frame.delivery, 'critical_only');
        assert.equal(frame.attention_id, 'workflow:' + wid);
        assert.equal(frame.schedule_id, sid);
        assert.equal(item.subject.environment, 'prod');
        record('critical-breakthrough-readback', { environment, setup: criticalSetup,
          attention: { id: item.id, reason: item.reason, class: item.class, severity: item.severity, kind: item.kind, subject: item.subject?.id, environment: item.subject.environment },
          ordinary_attention_observed: normalControlObserved,
          frame, native_boundary: 'Linux verifies the released Cockpit delivery hint and Needs you readback; system notification display requires signed macOS Desktop.' });
      } catch (error) {
        record('critical-breakthrough-incomplete', {
          status: error instanceof ObservationTimeout ? 'inconclusive' : 'failed',
          reason: error.message.split('\n')[0],
        });
        process.exitCode = 1;
      }
    }
    assert.equal(paused.state.auto_pause?.paused_reason, 'repeated_failures');
    assert.equal(paused.state.auto_pause?.consecutive_failures, 5);
    assert.equal(paused.rows.length, 5);
    assert.ok(paused.state.auto_pause?.failure_class);
    assert.ok(paused.rows.every(row => row.status === 'failed' && row.request_source === 'scheduler'));
    assert.equal(seen.size, 5);
    const failures = paused.rows.map(row => row.id).sort();
    const pausedAt = Date.parse(paused.state.auto_pause?.since);
    assert.ok(Number.isFinite(pausedAt));
    const followingDue = nextMinute(Math.max(pausedAt, Date.now()));
    record('next-paused-due', { due: new Date(followingDue).toISOString(), executionIds: failures });
    await delay(Math.max(0, followingDue + 18000 - Date.now()));
    const noLaunch = await snapshot();
    record('next-paused-due-readback', { due: new Date(followingDue).toISOString(), executionDelta: noLaunch.rows.length - failures.length, ...noLaunch });
    assert.deepEqual(noLaunch.rows.map(row => row.id).sort(), failures);
    assert.equal(noLaunch.state.paused, true);

    const corrected = await api('/v1/schedules/' + sid, 200, 'PUT', { input: { decision: 'approved' } });
    assert.equal(corrected.paused, true);
    const resumed = await api('/v1/schedules/' + sid, 200, 'PUT', { paused: false });
    const resumedAt = Date.now();
    record('operator-resume', { corrected, resumed, resumedAt: new Date(resumedAt).toISOString() });
    assert.equal(resumed.paused, false);
    assert.equal(resumed.auto_pause, null);
    const recovered = await poll(resumedAt + 150000, snapshot, value => value.rows.some(row =>
      row.status === 'succeeded' && !failures.includes(row.id) && value.receipts.some(item => item.execution_id === row.id)), 'recovery occurrence');
    record('recovery-readback', { executionDelta: recovered.rows.length - failures.length, ...recovered });
    assert.equal(recovered.rows.length, failures.length + 1);
    const success = recovered.rows.find(row => !failures.includes(row.id));
    const { items } = await api('/v1/executions/' + success.id + '/steps', 200);
    assert.deepEqual(items.find(step => step.step_key === 'validate')?.output_preview, { accepted: true, reference: 'QA-ORDER-001' });
    assert.equal(success.execution_authority_id, authorityId);
    assert.equal(recovered.state.paused, false);
    status = 'passed';
  } catch (error) {
    status = error instanceof ObservationTimeout ? 'inconclusive' : error instanceof assert.AssertionError ? 'failed' : 'blocked';
    record('interruption', { status, type: error.name, reason: error.message.split('\n')[0],
      ...(typeof error.actual === 'number' && { actual_http: error.actual, expected_http: error.expected }) });
    process.exitCode = 1;
  } finally {
    if (stream) await stream.close();
    if (sid) {
      const deleted = await api('/v1/schedules/' + sid, 200, 'DELETE');
      record('cleanup-schedule', { deleted });
    }
    record('result', { status });
  }

}

if (expiryCase) await expiredAuthorityCase();
else await autoPauseCase();
