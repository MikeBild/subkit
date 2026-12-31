import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const playwright = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { chromium } = playwright.default ?? playwright;
const base = new URL(process.env.QA_BASE);
assert.equal(base.hostname, '127.0.0.1');
const mode = process.env.QA_MODE;
const revisionScheduleMode = ['revision_schedule_input', 'revision_schedule_zone'].includes(mode);
const missedTimes = mode === 'merged' ? Number(process.env.QA_MISSED_TIMES ?? '2') : 1;
assert.ok([1, 2, 3].includes(missedTimes));
const intervalMode = ['fast', 'interval_exclusion', 'interval_validation', 'input_edit_cadence'].includes(mode);
const intervalSeconds = intervalMode ? Number(process.env.QA_SCHEDULE_SECONDS ?? '15') : null;
if (intervalMode) assert.ok(intervalSeconds === 15 || intervalSeconds === 25);
const minute = 60_000;
const iso = (time = Date.now()) => new Date(time).toISOString();
const contract = JSON.parse(readFileSync(process.env.QA_CONTRACT_PATH, 'utf8'));
const report = {
  release: process.env.QA_RELEASE_TAG,
  mode,
  contract: contract.contract,
  expected: contract.expected,
  started_at: iso(),
  status: 'inconclusive',
  observed: { http: [], requests: [], outcomes: [], receiver: [], lifecycle: [] },
};
const save = () => writeFileSync('evidence/result.json', JSON.stringify(report, null, 2) + '\n');
let key;
let engine;
let browser;
let receiver;
let stockRecovered = false;
let scheduleId;
let controlScheduleId;
let firstDue;

function logRequest(method, path, status, startedAt, identity) {
  report.observed.requests.push({
    method, route: new URL(path, base).pathname, status,
    started_at: iso(startedAt), finished_at: iso(), identity,
  });
}
async function api(method, path, body, expected = 200, identity = { key, label: 'operator' }) {
  const startedAt = Date.now();
  const response = await fetch(new URL(path, base), {
    method,
    headers: { 'content-type': 'application/json', ...(identity.key ? { authorization: 'Bearer ' + identity.key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const result = response.status === 204 ? {} : await response.json();
  logRequest(method, path, response.status, startedAt, identity.label);
  if (method !== 'GET' || response.status !== expected) {
    report.observed.http.push({ method, path, status: response.status, code: result.code ?? null });
  }
  if (expected === null) return { status: response.status, body: result };
  assert.equal(response.status, expected, method + ' ' + path);
  return result;
}

async function observe(read, description, milliseconds = 100_000) {
  const deadline = Date.now() + milliseconds;
  do {
    const value = await read();
    if (value) return value;
    await delay(750);
  } while (Date.now() < deadline);
  throw new Error('Observation timed out: ' + description);
}

async function ready() {
  try {
    return (await fetch(new URL('/ready', base), { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

async function startEngine() {
  const log = openSync('engine.private.log', 'a');
  engine = spawn(process.env.QA_ENGINE, [], {
    stdio: ['ignore', log, log],
    env: {
      PATH: process.env.PATH, TZ: 'UTC', HOME: 'home', CONFIGURATION_DIRECTORY: 'config',
      STATE_DIRECTORY: 'state', NODE_ENV: 'production', ENGINE_LISTEN_HOST: '127.0.0.1',
      PORT: base.port, DATABASE_URL: process.env.QA_DATABASE_URL, MASTER_KEY: process.env.QA_MASTER_KEY,
      SUBKIT_BOOTSTRAP_KEY: readFileSync('bootstrap-token', 'utf8'), LLM_PROVIDER: 'mock', SUBKIT_ALLOW_MOCK: '1',
      OBJECT_STORAGE_ENDPOINT: process.env.QA_OBJECT_STORAGE_ENDPOINT, OBJECT_STORAGE_REGION: 'us-east-1',
      OBJECT_STORAGE_BUCKET: 'subkit', OBJECT_STORAGE_ACCESS_KEY_ID: 'subkit',
      OBJECT_STORAGE_SECRET_ACCESS_KEY: process.env.QA_OBJECT_STORAGE_SECRET_ACCESS_KEY, OBJECT_STORAGE_PATH_STYLE: 'true',
    },
  });
  closeSync(log);
  await once(engine, 'spawn');
  await observe(ready, 'Engine readiness', 50_000);
  report.observed.lifecycle.push({ state: 'ready', at: iso() });
}

async function stopEngine() {
  if (engine && engine.exitCode === null && engine.signalCode === null) {
    const exited = once(engine, 'exit');
    engine.kill('SIGTERM');
    const timer = setTimeout(() => engine.kill('SIGKILL'), 10_000);
    try { await exited; } finally { clearTimeout(timer); }
  }
  report.observed.lifecycle.push({
    state: 'stopped', at: iso(), exit_code: engine?.exitCode ?? null, signal: engine?.signalCode ?? null,
  });
}

async function signIn(personalKey, locale = 'en-US') {
  const context = await browser.newContext({ locale, viewport: { width: 1400, height: 950 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(personalKey);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({ visible: true });
  await page.getByTestId('nav-workflows').filter({ visible: true }).or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  return page;
}

journey: try {
  await startEngine();
  const boot=await api('POST','/v1/bootstrap/complete',{
    token:readFileSync('bootstrap-token','utf8'),admin_email:'scheduler@example.test',tenant_name:'Synthetic scheduler recovery',llm_provider:'mock',llm_api_key:'mock',
  });
  key=boot.api_key;
  const personal=await api('POST','/v1/identity/api-keys',{owner_kind:'user',owner_id:boot.user_id,name:'Scheduler operator',
    expires_at:new Date(Date.now()+3600000).toISOString()},201);
  browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
  const page=await signIn(personal.plaintext_key);
  let steps = [{ id: 'result', kind: 'transform', expression: 'return 17;' }];
  if (mode === 'causes' || mode === 'streak') {
    const availability = [false, false, true, false, false, true];
    const httpStatuses = [422, 422, 403, 200];
    receiver = http.createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== '/stock') {
        response.writeHead(404).end();
        return;
      }
      const at = Date.now();
      const dueIndex = Math.floor((at - (firstDue ?? at)) / minute);
      const available = availability[dueIndex] ?? true;
      const status = mode === 'causes' ? httpStatuses[dueIndex] ?? 200 : 200;
      report.observed.receiver.push({ at: iso(at), method: request.method, route: request.url, due_index: dueIndex, available, status });
      save();
      response.writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify(status === 200
          ? { available, stock: mode === 'causes' || available ? 17 : null }
          : { message: status === 403 ? 'Synthetic sign-in rejected' : 'Synthetic stock query rejected' }));
    });
    receiver.listen(0, '127.0.0.1');
    await once(receiver, 'listening');
    await api('PUT', '/v1/settings/egress.mode', { value: 'permissive' });
    await observe(async () => (await api('GET', '/v1/settings/egress.mode')).value === 'permissive', 'egress setting');
    const connector = await api('POST', '/v1/connectors', {
      name: 'Synthetic stock service', slug: 'synthetic-stock', environment: 'dev',
      driver: 'http', auth_type: 'none', base_url: 'http://127.0.0.1:' + receiver.address().port,
    }, 201);
    steps = [{
      id: 'result', kind: 'request', connector_id: connector.id, path: '/stock',
      method: 'GET', side_effects: 'read', timeout_ms: 5000, max_retries: 0,
      boundary: { variables: {}, max_body_bytes: 1024, max_calls: 1 },
    }];
    if (mode === 'streak') {
      steps.push({
        id: 'validate-stock', kind: 'transform', expression:
          'if (!input.scope.result.data.available) throw new Error("Synthetic stock data unavailable"); return input.scope.result.data.stock;',
      });
    }
  }
  if (mode === 'write_timeout') {
    receiver = http.createServer(async (request, response) => {
      const reply = (status, value) => {
        if (!response.destroyed) response.writeHead(status, { 'content-type': 'application/json' })
          .end(JSON.stringify(value));
      };
      if (request.method === 'GET' && request.url === '/journal') {
        reply(200, report.observed.receiver);
        return;
      }
      if (request.method !== 'POST' || request.url !== '/write') {
        reply(404, { error: 'unknown synthetic route' });
        return;
      }
      let raw = '';
      for await (const chunk of request) raw += chunk;
      if (JSON.parse(raw).bucket !== 'synthetic') {
        reply(422, { error: 'wrong synthetic fixture' });
        return;
      }
      const effect = { at: iso(), route: request.url, method: request.method,
        number: report.observed.receiver.length + 1, healthy: stockRecovered };
      report.observed.receiver.push(effect);
      response.once('close', () => {
        effect.closed_at = iso();
        effect.response_completed = response.writableFinished;
      });
      if (stockRecovered) reply(201, { receipt: effect.number });
      else setTimeout(() => reply(201, { receipt: effect.number }), 4000);
    });
    receiver.listen(0, '127.0.0.1');
    await once(receiver, 'listening');
    await api('PUT', '/v1/settings/egress.mode', { value: 'permissive' });
    await observe(async () => (await api('GET', '/v1/settings/egress.mode')).value === 'permissive', 'egress setting');
    const connector = await api('POST', '/v1/connectors', {
      name: 'Synthetic receiver for a timed-out write', slug: 'synthetic-timeout-write', environment: 'dev',
      driver: 'http', auth_type: 'none', base_url: 'http://127.0.0.1:' + receiver.address().port,
    }, 201);
    steps = [{
      id: 'result', kind: 'request', connector_id: connector.id, path: '/write',
      method: 'POST', side_effects: 'write', timeout_ms: 1200, max_retries: 0,
      body: { bucket: 'synthetic' },
      boundary: { variables: {}, max_body_bytes: 1024, max_calls: 1 },
    }];
  }
  if (mode === 'timeout_remedy' || mode === 'timeout_attention') {
    receiver = http.createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== '/stock') {
        response.writeHead(404).end();
        return;
      }
      const receipt = { at: iso(), method: request.method, route: request.url, recovered: stockRecovered };
      report.observed.receiver.push(receipt);
      response.once('close', () => {
        receipt.closed_at = iso();
        receipt.response_completed = response.writableFinished;
      });
      const reply = () => {
        if (!response.destroyed) response.writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ stock: 17 }));
      };
      if (stockRecovered && mode === 'timeout_attention') response.writeHead(403, { 'content-type': 'application/json' })
        .end(JSON.stringify({ message: 'Synthetic stock service rejected the request' }));
      else if (stockRecovered) reply();
      else setTimeout(reply, 3000);
    });
    receiver.listen(0, '127.0.0.1');
    await once(receiver, 'listening');
    await api('PUT', '/v1/settings/egress.mode', { value: 'permissive' });
    await observe(async () => (await api('GET', '/v1/settings/egress.mode')).value === 'permissive', 'egress setting');
    const connector = await api('POST', '/v1/connectors', {
      name: 'Synthetic delayed stock service', slug: 'synthetic-delayed-stock', environment: 'dev',
      driver: 'http', auth_type: 'none', base_url: 'http://127.0.0.1:' + receiver.address().port,
    }, 201);
    steps = [{
      id: 'result', kind: 'request', connector_id: connector.id, path: '/stock',
      method: 'GET', side_effects: 'read', timeout_ms: 1000, max_retries: 0,
      boundary: { variables: {}, max_body_bytes: 1024, max_calls: 1 },
    }];
  }
  const boundDue = Math.ceil((Date.now() + 55_000) / minute) * minute;
  const boundCron = [boundDue, boundDue + minute, boundDue + 2 * minute]
    .map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *';
  const trigger = { kind: 'schedule', cron: boundCron, tz: 'UTC', execution_mode: 'dev' };
  const batchSchema = { type: 'object', required: ['batch'], properties: { batch: { type: 'integer' } } };
  const draft=await api('POST','/v1/workflows/drafts',{definition:{
    name:mode === 'calendar_german' ? 'Bestandsprüfung – Straße & Größen' : 'Synthetic scheduled stock check',slug:'synthetic-scheduled-stock-check',
    ...(['upsert_audit', 'input_edit_cadence', 'calendar_input_edit'].includes(mode) || revisionScheduleMode ? {
      input_schema: batchSchema,
      steps: [{ id: 'result', kind: 'transform', expression: 'return input.input.batch;' }],
    } : { steps }),
    ...(revisionScheduleMode ? { trigger } : {}),
  }},201);
  const path='/v1/workflows/'+draft.workflow_id;
  async function approve(versionId, previous, workflowPath = path) {
    const preview = await api('GET', workflowPath + '/versions/' + versionId + '/authority-preview?environment=dev');
    const startedAt = Date.now();
    const authorityLifetime = mode === 'timeout_attention' ? 14 * 24 * 60 * minute : 900_000;
    const grant = await page.evaluate(async ({ path, body }) => {
      const session = await (await fetch('/v1/cockpit/bootstrap')).json();
      const response = await fetch(path + '/execution-authorities', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-subkit-csrf': session.csrf_token },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      return { http: response.status, id: data.id, code: data.code ?? null };
    }, { path: workflowPath, body: {
      workflow_version_id: versionId, expected_manifest_digest: preview.digest, execution_environment: 'dev',
      valid_from: preview.suggested_bounds.valid_from, valid_until: new Date(Date.now() + authorityLifetime).toISOString(),
      max_runs: 12, activation: { expected_current_version_id: previous },
    } });
    logRequest('POST', workflowPath + '/execution-authorities', grant.http, startedAt, 'Cockpit session HTTP');
    assert.equal(grant.http, 201);
    return grant;
  }
  report.approval = await approve(draft.version_id, null);
  const reader = await api('POST', '/v1/identity/users', {
    email: 'scheduler-reader@example.test', display_name: 'Synthetic scheduler reader', role: 'member',
  }, 201);
  const readerKey = await api('POST', '/v1/identity/api-keys', {
    name: 'Independent schedule history readback', owner_kind: 'user', owner_id: reader.id,
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201);
  const readIdentity = { key: readerKey.plaintext_key, label: 'independent member' };
  const readerSelf = await api('GET', '/v1/identity/whoami', undefined, 200, readIdentity);
  assert.equal(readerSelf.id, reader.id);
  assert.notEqual(readerSelf.id, boot.user_id);
  report.observed.independent_reader = { id: readerSelf.id, kind: readerSelf.kind };
  const nextMinute = Math.ceil((Date.now() + (mode === 'pause_hold' ? 55_000 : 25_000)) / minute) * minute;
  const due = mode === 'calendar' ? Date.parse(process.env.QA_CALENDAR_DUE_UTC)
    : revisionScheduleMode ? boundDue : nextMinute;
  const timezone = mode === 'calendar' ? process.env.QA_CALENDAR_ZONE
    : mode === 'calendar_german' ? 'Australia/Adelaide'
      : ['interval_exclusion', 'calendar_forecast'].includes(mode) ? 'Asia/Kathmandu' : 'UTC';
  const calControl = mode === 'calendar' ? process.env.QA_CALENDAR_CONTROL : null;
  const calendarDate = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' });
  let input = mode === 'input_edit_cadence' ? { batch: 17 } : {};
  if (mode === 'calendar_input_edit') input = { batch: 17, skip_dates: [calendarDate.format(due)] };
  if (mode === 'calendar') {
    assert.ok(['excluded', 'allowed'].includes(calControl));
    assert.ok(Number.isFinite(due) && due > Date.now() + 30_000);
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    assert.equal(clock.format(due), '23:59');
    assert.equal(clock.format(due + minute), '00:00');
    assert.equal(calendarDate.format(Date.now()), calendarDate.format(due));
    assert.notEqual(calendarDate.format(due + minute), calendarDate.format(due));
    if (calControl === 'excluded') input = { skip_dates: [calendarDate.format(due)] };
    report.observed.calendar_plan = { timezone, control: calControl, due_at: iso(due),
      due_date: calendarDate.format(due), restart_date: calendarDate.format(due + minute), input };
  }
  if (mode === 'interval_exclusion') input = { skip_dates: [calendarDate.format(Date.now())] };
  if (mode === 'pagination' || mode === 'calendar_german') input = { skip_dates: [calendarDate.format(due)] };
  const localParts = instant => Object.fromEntries(new Intl.DateTimeFormat('en-GB',
    { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(instant).map(part => [part.type, part.value]));
  const secondForecastDue = due + 2 * minute;
  const dailyCron = instant => {
    const parts = localParts(instant);
    return `${Number(parts.minute)} ${Number(parts.hour)} * * *`;
  };
  let forecastCron;
  if (mode === 'calendar_forecast') {
    const first = localParts(due);
    const second = localParts(secondForecastDue);
    assert.equal(first.hour, second.hour);
    assert.notEqual(first.hour, '00');
    forecastCron = `${Number(first.minute)},${Number(second.minute)} ${Number(first.hour)} * * *`;
  }
  const dueWindow = Array.from({ length: missedTimes }, (_, offset) => due + offset * minute);
  const cron = ['outage', 'merged', 'offset', 'timeout_remedy'].includes(mode)
    ? dueWindow.map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *'
    : {
        timeout_attention: [due, due + minute].map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *',
        write_timeout: [due, due + minute].map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *',
        timezone_validation: [due, due + minute, due + 2 * minute].map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *',
        fast: 'every:' + intervalSeconds,
        interval_exclusion: 'every:' + intervalSeconds,
        calendar_forecast: forecastCron,
        interval_validation: 'every:' + intervalSeconds,
        upsert_audit: 'every:15',
        input_edit_cadence: 'every:' + intervalSeconds,
        calendar_input_edit: dailyCron(due),
        calendar_german: dailyCron(due),
        late_threshold: dailyCron(due),
        revision_schedule_input: boundCron,
        revision_schedule_zone: boundCron,
        calendar: '59 23 * * *',
        pagination: [due, due + minute].map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *',
        pause_hold: [due, due + minute].map(instant => new Date(instant).getUTCMinutes()).join(',') + ' * * * *',
      }[mode] ?? '* * * * *';
  let schedule;
  if (mode === 'upsert_audit') {
    const writer = await api('POST', '/v1/identity/users', {
      email: 'scheduler-writer@example.test', display_name: 'Synthetic concurrent schedule writer', role: 'member',
    }, 201);
    const writerKey = await api('POST', '/v1/identity/api-keys', {
      name: 'Concurrent schedule writer', owner_kind: 'user', owner_id: writer.id,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    }, 201);
    const writerIdentity = { key: writerKey.plaintext_key, label: 'second schedule writer' };
    const writerSelf = await api('GET', '/v1/identity/whoami', undefined, 200, writerIdentity);
    assert.equal(writerSelf.id, writer.id);
    const payload = { workflow_id: draft.workflow_id, cron, timezone, execution_mode: 'dev' };
    const responses = await Promise.all([
      api('POST', '/v1/schedules', { ...payload, input: { batch: 17 } }, null, readIdentity),
      api('POST', '/v1/schedules', { ...payload, input: { batch: 23 } }, null, writerIdentity),
    ]);
    report.observed.upsert_audit = { actors: [reader.id, writer.id], responses };
    save();
    assert.ok(responses.every(response => [200, 201].includes(response.status)));
    const ids = new Set(responses.map(response => response.body.id));
    assert.equal(ids.size, 1);
    schedule = responses[0].body;
    input = (await api('GET', '/v1/schedules?workflow_id=' + draft.workflow_id)).schedules[0].input;
    assert.ok([17, 23].includes(input.batch));
  } else if (revisionScheduleMode) {
    const [bound] = (await api('GET', '/v1/schedules?workflow_id=' + draft.workflow_id)).schedules;
    assert.ok(bound);
    assert.equal(bound.cron, boundCron);
    scheduleId = bound.id;
    input = { ...(bound.input ?? {}), batch: 17 };
    schedule = await api('PUT', '/v1/schedules/' + bound.id, { input });
    assert.ok(Date.now() < due);
  } else {
    schedule = await api('POST', '/v1/schedules', {
      workflow_id: draft.workflow_id, cron, timezone, execution_mode: 'dev', input,
    }, 201);
  }
  scheduleId = schedule.id;
  firstDue = (Math.floor(Date.parse(schedule.created_at) / minute) + 1) * minute;
  const history = async () => (await api('GET', path + '/schedule-occurrences', undefined, 200, readIdentity)).items
    .filter(row => row.schedule_id === scheduleId);
  const executions = async () => (await api('GET', '/v1/executions?workflow_id=' + draft.workflow_id,
    undefined, 200, readIdentity)).items;
  const readSchedule = async identity => (await api('GET', '/v1/schedules?workflow_id=' + draft.workflow_id,
    undefined, 200, identity)).schedules.find(row => row.id === scheduleId);
  report.observed.schedule = await readSchedule();
  assert.equal(report.observed.schedule.paused, false);
  assert.deepEqual(report.observed.schedule.input, input);
  assert.deepEqual(await executions(), []);
  assert.deepEqual(await history(), []);
  save();

  async function readRun(row) {
    const route = '/v1/executions/' + row.execution_id;
    const execution = await api('GET', route);
    const { items } = await api('GET', route + '/steps');
    const step = items.find(item => item.step_key === (mode === 'streak' ? 'validate-stock' : 'result'));
    const entry = {
      occurrence: row, id: execution.id, source: execution.request_source,
      status: execution.status, error_code: execution.outcome?.error_code,
      cause: execution.outcome?.cause_class, step: step && {
        status: step.status, output: step.output_preview, error_code: step.error?.code,
      },
    };
    report.observed.outcomes.push(entry);
    save();
    assert.equal(entry.source, 'scheduler');
    return entry;
  }

  async function readDue(due) {
    return observe(async () => {
      const rows = await history();
      report.observed.history = rows;
      return rows.find(item => Date.parse(item.due_at) === due
        && (['failed', 'succeeded'].includes(item.run_outcome) || !item.execution_id));
    }, 'terminal occurrence for ' + iso(due), Math.max(20_000, due + 75_000 - Date.now()));
  }

  async function editScheduleBatch(screenshotPath) {
    const workflowUrl = new URL('/cockpit/workflows/' + draft.workflow_id, base).href;
    const openSchedulePanel = async browserPage => {
      await browserPage.goto(workflowUrl);
      const card = browserPage.getByTestId('workflow-invocation-tab-schedule');
      if (!await card.isVisible()) await browserPage.getByTestId('workflow-section-use-toggle').click();
      await card.click();
      await browserPage.getByTestId('workflow-schedule').waitFor();
    };
    await openSchedulePanel(page);
    await page.getByTestId('schedule-menu').click();
    await page.getByTestId('schedule-edit').click();
    const dialog = page.getByTestId('schedule-dialog');
    const inputField = dialog.getByTestId('schedule-inputs').getByLabel('batch', { exact: false });
    assert.equal(await inputField.inputValue(), '17');
    await inputField.fill('23');
    const schedulePath = '/v1/schedules/' + scheduleId;
    const startedAt = Date.now();
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'PUT'
        && new URL(response.url()).pathname === schedulePath),
      dialog.getByRole('button', { name: 'Save', exact: true }).click(),
    ]);
    logRequest('PUT', schedulePath, response.status(), startedAt, 'Cockpit schedule input editor');
    assert.equal(response.status(), 200);
    await dialog.waitFor({ state: 'hidden' });
    const overview = await signIn(personal.plaintext_key);
    await openSchedulePanel(overview);
    await overview.screenshot({ path: screenshotPath,
      mask: [overview.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })] });
    await overview.context().close();
    return { startedAt, request: response.request().postDataJSON(), status: response.status() };
  }

  let causeBackoff;
  let missingFastHistory = false;
  let executedExcludedDay = false;
  let calendarSkip;
  let lostHistoryRow = false;
  let offsetResponse;
  let localizedCalendarMismatch = false;
  let lateThresholdMismatch = false;
  let pauseRefused = false;
  let pauseHeld;
  let wrongTimeoutAction = false;
  let intervalExclusionFailed = false;
  let timeoutMissingFromAttention = false;
  let calendarForecastFailed = false;
  let intervalValidationFailed = false;
  let timezoneValidationFailed = false;
  let upsertAuditFailed = false;
  let repeatedTimedOutWrite = false;
  let editChangedCadence = false;
  let editLostDateExclusion = false;
  let revisionLostInput = false;
  if (mode === 'outage' || mode === 'merged') {
    await stopEngine();
    assert.ok(Date.now() < due, 'Engine must stop before the missed due time');
    const missed = [];
    for (const instant of dueWindow) {
      await delay(Math.max(0, instant + 1000 - Date.now()));
      const receipt = { due_at: iso(instant), checked_at: iso(), engine_ready: await ready() };
      assert.equal(receipt.engine_ready, false);
      missed.push(receipt);
      report.observed.missed = mode === 'outage' ? missed[0] : missed;
      save();
    }
    const restartAfter = mode === 'outage' ? due + 5 * minute + 5000 : dueWindow.at(-1) + 6500;
    await delay(Math.max(0, restartAfter - Date.now()));
    assert.equal(await ready(), false);
    await startEngine();
    const row = await observe(async () => {
      const rows = await history();
      report.observed.history = rows;
      return rows.find(item => item.execution_id && item.run_outcome === 'succeeded');
    }, 'successful run after restarting');
    const run = await readRun(row);
    assert.equal(Date.parse(row.due_at), due);
    assert.equal(Date.parse(row.last_due_at), dueWindow.at(-1));
    assert.ok(Date.parse(row.started_at) > (mode === 'outage' ? due + 5 * minute : dueWindow.at(-1)));
    assert.equal(row.state, 'ran_late');
    assert.equal(row.reason_code, mode === 'outage' ? 'late_start' : 'merged_missed');
    assert.equal(row.skipped_count, missedTimes - 1);
    assert.equal(run.step?.output, 17);
    assert.deepEqual((await executions()).map(e => e.id), [run.id]);
  } else if (mode === 'calendar') {
    await stopEngine();
    assert.ok(Date.now() < due);
    await delay(due + 1000 - Date.now());
    report.observed.missed = { due_at: iso(due), checked_at: iso(), engine_ready: await ready() };
    assert.equal(report.observed.missed.engine_ready, false);
    save();
    await delay(Math.max(0, due + minute + 6000 - Date.now()));
    assert.equal(await ready(), false);
    assert.equal(calendarDate.format(Date.now()), report.observed.calendar_plan.restart_date);
    await startEngine();
    const persistedSchedule = await readSchedule();
    assert.deepEqual(persistedSchedule.input, input);
    assert.equal(persistedSchedule.timezone, timezone);
    report.observed.unchanged_input = persistedSchedule.input;
    const row = await readDue(due);
    report.observed.calendar_receipt = row;
    if (row.execution_id) {
      const run = await readRun(row);
      assert.equal(run.step?.output, 17);
      assert.equal(run.status, 'succeeded');
      assert.deepEqual((await executions()).map(item => item.id), [run.id]);
      executedExcludedDay = calControl === 'excluded';
    } else {
      assert.equal(calControl, 'excluded');
      assert.equal(row.state, 'skipped');
      assert.equal(row.reason_code, 'calendar_skip_date');
      assert.deepEqual(await executions(), []);
      calendarSkip = row;
    }
    save();
  } else if (mode === 'late_threshold') {
    const laterDue = due + 2 * minute;
    const peer = await api('POST', '/v1/workflows/drafts', { definition: {
      name: 'Synthetic later stock check', slug: 'synthetic-late-threshold-peer', steps,
    } }, 201);
    const peerPath = '/v1/workflows/' + peer.workflow_id;
    await approve(peer.version_id, null, peerPath);
    const peerSchedule = await api('POST', '/v1/schedules', {
      workflow_id: peer.workflow_id, cron: dailyCron(laterDue), timezone, execution_mode: 'dev', input: {},
    }, 201);
    controlScheduleId = peerSchedule.id;
    assert.deepEqual((await api('GET', peerPath + '/schedule-occurrences', undefined, 200, readIdentity)).items, []);
    await stopEngine();
    const firstStop = report.observed.lifecycle.at(-1);
    assert.equal(firstStop.signal, null);
    assert.ok(Date.now() < due);
    const missed = [];
    for (const instant of [due, laterDue]) {
      await delay(Math.max(0, instant + 1000 - Date.now()));
      const checked = { due_at: iso(instant), checked_at: iso(), ready: await ready() };
      assert.equal(checked.ready, false);
      missed.push(checked);
    }
    report.observed.missed = missed;
    save();
    await delay(Math.max(0, due + 5 * minute + 8000 - Date.now()));
    assert.equal(await ready(), false);
    await startEngine();
    const trials = [];
    for (const fixture of [
      { workflowId: draft.workflow_id, workflowPath: path, id: scheduleId, instant: due, late: true },
      { workflowId: peer.workflow_id, workflowPath: peerPath, id: controlScheduleId, instant: laterDue, late: false },
    ]) {
      const occurrencePath = fixture.workflowPath + '/schedule-occurrences';
      const row = await observe(async () => {
        const { items } = await api('GET', occurrencePath, undefined, 200, readIdentity);
        return items.find(item => item.schedule_id === fixture.id
          && Date.parse(item.due_at) === fixture.instant && item.run_outcome === 'succeeded');
      }, 'one linked post-restart execution for ' + iso(fixture.instant));
      const run = await readRun(row);
      assert.equal(run.step?.output, 17);
      const independentRuns = await api('GET', '/v1/executions?workflow_id=' + fixture.workflowId,
        undefined, 200, readIdentity);
      assert.deepEqual(independentRuns.items.map(item => item.id), [run.id]);
      const startDelayMs = Date.parse(row.started_at) - fixture.instant;
      assert.ok(startDelayMs > 0);
      assert.equal(startDelayMs > 5 * minute, fixture.late, 'actual start must fall on the intended side of the cutoff');
      const matches = fixture.late
        ? row.reason_code === 'late_start' && row.state === 'ran_late'
        : row.reason_code !== 'late_start' && row.state !== 'ran_late';
      trials.push({ row, start_delay_ms: startDelayMs, expected_late: fixture.late, matches });
      lateThresholdMismatch ||= !matches;
    }
    report.observed.late_threshold = trials;
  } else if (mode === 'calendar_german') {
    const control = await api('POST', '/v1/workflows/drafts', { definition: {
      name: 'Bestandsprüfung – Kontrolllauf', slug: 'synthetic-schedule-german-control', steps,
    } }, 201);
    const controlPath = '/v1/workflows/' + control.workflow_id;
    await approve(control.version_id, null, controlPath);
    const controlSchedule = await api('POST', '/v1/schedules', {
      workflow_id: control.workflow_id, cron, timezone, execution_mode: 'dev', input: {},
    }, 201);
    controlScheduleId = controlSchedule.id;
    assert.ok(Date.now() < due);
    const excluded = await readDue(due);
    assert.equal(excluded.state, 'skipped');
    assert.equal(excluded.reason_code, 'calendar_skip_date');
    assert.equal(excluded.execution_id, null);
    assert.deepEqual(await executions(), []);
    const allowed = await observe(async () => {
      const history = await api('GET', controlPath + '/schedule-occurrences', undefined, 200, readIdentity);
      return history.items.find(row => Date.parse(row.due_at) === due && row.run_outcome === 'succeeded');
    }, 'successful control on the same local date');
    assert.equal(allowed.schedule_id, controlScheduleId);
    assert.equal(allowed.state, 'ran');
    assert.equal((await readRun(allowed)).step?.output, 17);
    const openGermanHistory = async (workflowId, evidenceName) => {
      const german = await signIn(personal.plaintext_key, 'de-DE');
      await german.goto(new URL('/cockpit/workflows/' + workflowId, base).href);
      const occurrencePath = '/v1/workflows/' + workflowId + '/schedule-occurrences';
      const startedAt = Date.now();
      const [response] = await Promise.all([
        german.waitForResponse(response => new URL(response.url()).pathname === occurrencePath),
        german.getByRole('tab', { name: 'Zeitplan', exact: true }).click(),
      ]);
      logRequest('GET', occurrencePath, response.status(), startedAt, 'reopened German Cockpit');
      assert.equal(response.status(), 200);
      const section = german.getByTestId('schedule-history');
      await section.waitFor({ state: 'visible' });
      await section.getByTestId(/schedule-occurrence-(?:skipped|ran|open-)/).first().waitFor();
      const display = await section.innerText();
      await german.screenshot({ path: 'evidence/' + evidenceName,
        mask: [german.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })] });
      await german.context().close();
      return display;
    };
    const controlText = await openGermanHistory(control.workflow_id, 'german-control.png');
    const excludedText = await openGermanHistory(draft.workflow_id, 'german-excluded.png');
    report.observed.localized_calendar = {
      due: iso(due), timezone, local_date: calendarDate.format(due), excluded, allowed,
      excluded_text: excludedText, control_text: controlText,
    };
    localizedCalendarMismatch = !/Dieser Tag ist im Zeitplan ausgenommen/i.test(excludedText)
      || /Run öffnen|Open the run/i.test(excludedText)
      || !/Pünktlich/i.test(controlText)
      || !/Run öffnen/i.test(controlText);
    assert.deepEqual(await executions(), []);
  } else if (mode === 'pagination') {
    const excluded = await readDue(due);
    assert.equal(excluded.state, 'skipped');
    assert.equal(excluded.reason_code, 'calendar_skip_date');
    assert.equal(excluded.execution_id, null);
    assert.deepEqual(await executions(), []);
    await api('PUT', '/v1/schedules/' + scheduleId, { input: {} });
    assert.deepEqual((await readSchedule()).input, {});
    const allowed = await observe(async () => {
      const rows = await history();
      return rows.find(row => Date.parse(row.last_due_at) === due + minute && row.run_outcome === 'succeeded');
    }, 'the next allowed scheduled execution', 135_000);
    assert.equal((await readRun(allowed)).step?.output, 17);
    const occurrencePath = path + '/schedule-occurrences';
    const full = await api('GET', occurrencePath + '?limit=50', undefined, 200, readIdentity);
    assert.equal(full.items.length, 2);
    assert.deepEqual(new Set(full.items.map(row => row.id)), new Set([excluded.id, allowed.id]));
    const first = await api('GET', occurrencePath + '?limit=1', undefined, 200, readIdentity);
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0].id, full.items[0].id);
    assert.equal(typeof first.next_before, 'string');
    const second = await api('GET', occurrencePath + '?' + new URLSearchParams({
      limit: '1', before: first.next_before,
    }), undefined, 200, readIdentity);
    report.observed.pagination = { expected_ids: full.items.map(row => row.id), full, first, second };
    const observedIds = [...first.items, ...second.items].map(row => row.id);
    lostHistoryRow = JSON.stringify(observedIds) !== JSON.stringify(full.items.map(row => row.id));
    save();
  } else if (mode === 'offset') {
    const row = await readDue(due);
    assert.equal((await readRun(row)).step?.output, 17);
    const instant = due + 30_000;
    const utc = iso(instant);
    const offset = process.env.QA_HISTORY_TZ_OFFSET;
    assert.ok(offset === '+05:30' || offset === '-07:00');
    const offsetMinutes = offset === '+05:30' ? 330 : -420;
    const localized = iso(instant + offsetMinutes * 60_000).replace(/Z$/, offset);
    assert.equal(Date.parse(localized), Date.parse(utc));
    const occurrencePath = path + '/schedule-occurrences';
    const query = before => occurrencePath + '?' + new URLSearchParams({ before, limit: '1' });
    const earlier = await api('GET', query(iso(due)), undefined, 200, readIdentity);
    assert.deepEqual(earlier.items, []);
    const control = await api('GET', query(utc), undefined, 200, readIdentity);
    assert.deepEqual(control.items.map(item => item.id), [row.id]);
    const examined = await api('GET', query(localized), undefined, null, readIdentity);
    const matches = examined.status === 200
      && JSON.stringify(examined.body.items?.map(item => item.id)) === JSON.stringify([row.id]);
    offsetResponse = { route: query(localized), status: examined.status,
      code: examined.body.code ?? null, failed: !matches };
    report.observed.offset_query = { utc, localized, control, result: examined };
    save();
  } else if (mode === 'pause_hold') {
    const schedulePath = '/v1/schedules/' + scheduleId;
    const workflowUrl = new URL('/cockpit/workflows/' + draft.workflow_id, base).href;
    async function openScheduleSettings() {
      await page.goto(workflowUrl);
      const card = page.getByTestId('workflow-invocation-tab-schedule');
      if (!await card.isVisible()) await page.getByTestId('workflow-section-use-toggle').click();
      await card.click();
      await page.getByTestId('workflow-schedule').waitFor();
    }
    async function changePauseState() {
      await page.getByTestId('schedule-menu').click();
      const startedAt = Date.now();
      const [response] = await Promise.all([
        page.waitForResponse(response => response.request().method() === 'PUT'
          && new URL(response.url()).pathname === schedulePath),
        page.getByTestId('schedule-pause').click(),
      ]);
      const body = await response.json();
      logRequest('PUT', schedulePath, response.status(), startedAt, 'Cockpit schedule menu');
      return { status: response.status(), payload: response.request().postDataJSON(),
        code: body.code ?? null, message: body.message ?? null, details: body.details ?? null };
    }
    await openScheduleSettings();
    const controlPause = await changePauseState();
    assert.equal(controlPause.status, 200);
    assert.deepEqual(controlPause.payload, { paused: true });
    assert.equal((await readSchedule(readIdentity)).paused, true);
    await page.getByTestId('schedule-next-fact').getByText(/paused/i).waitFor();
    const controlResume = await changePauseState();
    assert.equal(controlResume.status, 200);
    assert.deepEqual(controlResume.payload, { paused: false });
    assert.equal((await readSchedule(readIdentity)).paused, false);
    report.observed.pause_control = { pause: controlPause, resume: controlResume };

    const live = await api('GET', path);
    const revision = await api('PUT', path + '/draft', {
      expected_draft_version_id: live.draft_version_id ?? null,
      expected_current_version_id: draft.version_id,
      definition: {
        name: 'Synthetic scheduled stock check', slug: 'synthetic-scheduled-stock-check',
        input_schema: { type: 'object', required: ['batch'], properties: { batch: { type: 'integer' } } },
        steps: [{ id: 'result', kind: 'transform', expression: 'return input.input.batch;' }],
      },
    });
    report.observed.revision_approval = await approve(revision.version_id, draft.version_id);
    assert.ok(Date.now() < due - 5000);
    pauseHeld = await readDue(due);
    assert.equal(pauseHeld.state, 'held');
    assert.equal(pauseHeld.reason_code, 'input_required');
    assert.equal(pauseHeld.execution_id, null);
    assert.deepEqual(await executions(), []);
    await openScheduleSettings();
    await page.getByTestId('schedule-input-required').waitFor();
    const observedPause = await changePauseState();
    assert.deepEqual(observedPause.payload, { paused: true });
    const afterPause = await readSchedule(readIdentity);
    report.observed.held_pause = { hold: pauseHeld, response: observedPause, readback: afterPause };
    if (observedPause.status === 200) {
      assert.equal(afterPause.paused, true);
    } else {
      assert.equal(observedPause.status, 400);
      assert.equal(observedPause.code, 'bad_request');
      assert.equal(afterPause.paused, false);
      await page.getByText('That did not work. You can try again or cancel.', { exact: true }).waitFor();
      pauseRefused = true;
    }
    await page.screenshot({ path: 'evidence/held-pause-response.png',
      mask: [page.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })] });
    await api('PUT', schedulePath, { input: { batch: 17 } });
    const repaired = await readSchedule(readIdentity);
    assert.deepEqual(repaired.input, { batch: 17 });
    report.observed.repaired_schedule = repaired;
    if (pauseRefused) {
      assert.equal(repaired.paused, false);
      const allowed = await observe(async () => (await history()).find(row =>
        row.run_outcome === 'succeeded' && Date.parse(row.last_due_at) === due + minute),
      'real scheduler run after controlled input repair', 125_000);
      assert.equal((await readRun(allowed)).step?.output, 17);
    } else {
      assert.equal(repaired.paused, true);
      await delay(Math.max(0, due + 2 * minute + 5000 - Date.now()));
      assert.deepEqual(await executions(), []);
    }
    save();
  } else if (revisionScheduleMode) {
    const initial = await readRun(await readDue(due));
    assert.equal(initial.status, 'succeeded');
    assert.equal(initial.step.output, 17);
    const live = await api('GET', path);
    const zone = mode === 'revision_schedule_zone' ? process.env.QA_TRIGGER_ZONE ?? 'Etc/UTC' : trigger.tz;
    assert.ok(['UTC', 'Etc/UTC', 'Etc/GMT'].includes(zone));
    const changedTrigger = { ...trigger, tz: zone };
    const changedStep = mode === 'revision_schedule_zone' ? 'return input.input.batch;' : 'return input.input.batch + 1;';
    const revision = await api('PUT', path + '/draft', {
      expected_draft_version_id: live.draft_version_id ?? null,
      expected_current_version_id: draft.version_id,
      definition: {
        name: 'Synthetic scheduled stock check', slug: 'synthetic-scheduled-stock-check',
        input_schema: batchSchema, trigger: changedTrigger,
        steps: [{ id: 'result', kind: 'transform', expression: changedStep }],
      },
    });
    const preview = await readSchedule(readIdentity);
    assert.deepEqual(preview.input, input);
    assert.equal(preview.id, schedule.id);
    const approval = await approve(revision.version_id, draft.version_id);
    const applied = await readSchedule(readIdentity);
    assert.equal(applied.id, schedule.id);
    assert.equal(applied.cron, preview.cron);
    assert.equal(applied.timezone, zone);
    assert.equal(applied.paused, false);
    revisionLostInput = applied.input?.batch !== 17;
    report.observed.revision_schedule_input = { before: preview, after: applied, approval, revision_id: revision.version_id, trigger_before: trigger, trigger_after: changedTrigger };
    save();
    const next = await readDue(due + minute);
    if (revisionLostInput) {
      assert.equal(next.reason_code, 'input_required');
      assert.equal(next.execution_id, null);
      assert.deepEqual((await executions()).map(row => row.id), [initial.id]);
      const heldPage = await signIn(personal.plaintext_key);
      await heldPage.goto(new URL('/cockpit/workflows/' + draft.workflow_id, base).href);
      await heldPage.getByRole('tab', { name: 'Schedule', exact: true }).click();
      await heldPage.getByText(/On hold: the run is missing input/i).first().waitFor();
      await heldPage.screenshot({ path: 'evidence/trigger-revision-input-hold.png',
        mask: [heldPage.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })] });
      await heldPage.context().close();
      await api('PUT', '/v1/schedules/' + scheduleId, { input });
      assert.deepEqual((await readSchedule(readIdentity)).input, input);
    }
    const restoreDue = due + 2 * minute;
    const resumed = revisionLostInput ? await observe(async () => {
      const rows = await history();
      report.observed.history = rows;
      return rows.find(row => Date.parse(row.last_due_at) === restoreDue && row.execution_id
        && ['succeeded', 'failed'].includes(row.run_outcome));
    }, 'terminal occurrence covering ' + iso(restoreDue), Math.max(20_000, restoreDue + 75_000 - Date.now())) : next;
    const restored = await readRun(resumed);
    assert.equal(restored.status, 'succeeded');
    assert.equal(restored.step.output, mode === 'revision_schedule_zone' ? 17 : 18);
    const memberRead = await api('GET', '/v1/executions/' + restored.id, undefined, 200, readIdentity);
    assert.equal(memberRead.workflow_version_id, revision.version_id);
    report.observed.revision_schedule_input.next = next;
    report.observed.revision_schedule_input.restored = restored.id;
    save();
  } else if (mode === 'calendar_input_edit') {
    const schedulePath = '/v1/schedules/' + scheduleId;
    const first = await readDue(due);
    assert.equal(first.reason_code, 'calendar_skip_date');
    assert.equal(first.execution_id, null);
    assert.deepEqual(await executions(), []);
    const secondDue = due + 2 * minute;
    const excludedDate = calendarDate.format(due);
    assert.equal(calendarDate.format(secondDue), excludedDate);
    const revisedCron = dailyCron(secondDue);
    await api('PUT', schedulePath, { cron: revisedCron });
    const before = await readSchedule(readIdentity);
    assert.deepEqual(before.input, { batch: 17, skip_dates: [excludedDate] });
    assert.equal(before.id, schedule.id);
    const edit = await editScheduleBatch('evidence/calendar-input-edit.png');
    const after = await readSchedule(readIdentity);
    assert.equal(after.id, schedule.id);
    assert.equal(after.cron, revisedCron);
    assert.equal(after.timezone, timezone);
    assert.equal(after.input.batch, 23);
    editLostDateExclusion = !after.input.skip_dates?.includes(excludedDate);
    report.observed.calendar_input_edit = { first, before, edit, after };
    save();
    assert.ok(Date.now() < secondDue);
    const second = await readDue(secondDue);
    if (editLostDateExclusion) {
      assert.ok(second.execution_id);
      const run = await readRun(second);
      assert.equal(run.status, 'succeeded');
      assert.equal(run.step.output, 23);
      assert.deepEqual((await executions()).map(row => row.id), [run.id]);
    } else {
      assert.equal(second.reason_code, 'calendar_skip_date');
      assert.equal(second.execution_id, null);
      assert.deepEqual(await executions(), []);
      const thirdDue = secondDue + minute;
      await api('PUT', schedulePath, { cron: dailyCron(thirdDue), input: { batch: 23 } });
      const control = await readRun(await readDue(thirdDue));
      assert.equal(control.status, 'succeeded');
      assert.equal(control.step.output, 23);
    }
    report.observed.calendar_input_edit.second = second;
    save();
  } else if (mode === 'input_edit_cadence') {
    const waitSucceeded = async (after, exclude) => observe(async () => (await executions())
      .find(row => row.request_source === 'scheduler' && row.status === 'succeeded'
        && Date.parse(row.created_at) >= after && !exclude.has(row.id)), 'scheduled interval execution', 85_000);
    const stepped = async (id, value) => {
      const { items } = await api('GET', '/v1/executions/' + id + '/steps', undefined, 200, readIdentity);
      assert.equal(items.find(row => row.step_key === 'result').output_preview, value);
    };
    const initial = await waitSucceeded(Date.parse(schedule.created_at), new Set());
    await stepped(initial.id, 17);
    const schedulePath = '/v1/schedules/' + scheduleId;
    const { startedAt, request, status } = await editScheduleBatch('evidence/input-edit-cadence.png');
    const persisted = await readSchedule(readIdentity);
    assert.equal(persisted.id, schedule.id);
    assert.deepEqual(persisted.input, { batch: 23 });
    editChangedCadence = persisted.cron !== cron;
    report.observed.input_edit_cadence = { before: schedule, saved: persisted,
      request, status, initial_execution_id: initial.id };
    let resumeAt = startedAt;
    if (editChangedCadence) {
      const scope = (await api('GET', path + '/invocation', undefined, 200, readIdentity)).schedules[0];
      const end = startedAt + (2 * intervalSeconds + 8) * 1000;
      assert.ok(Date.parse(scope.next_fire_at) > end);
      await delay(Math.max(0, end - Date.now()));
      const interrupted = (await executions()).filter(row => Date.parse(row.created_at) >= startedAt);
      assert.deepEqual(interrupted, []);
      report.observed.input_edit_cadence.no_execution_until = iso(end);
      resumeAt = Date.now();
      await api('PUT', schedulePath, { cron });
      const repaired = await readSchedule(readIdentity);
      assert.equal(repaired.cron, cron);
      assert.deepEqual(repaired.input, { batch: 23 });
    }
    const control = await waitSucceeded(resumeAt, new Set([initial.id]));
    await stepped(control.id, 23);
    report.observed.input_edit_cadence.control_execution_id = control.id;
    save();
  } else if (mode === 'write_timeout') {
    const journalUrl = 'http://127.0.0.1:' + receiver.address().port + '/journal';
    const journal = async () => {
      const response = await fetch(journalUrl, { signal: AbortSignal.timeout(3000) });
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.deepEqual(await journal(), []);
    const timedOut = await readRun(await readDue(due));
    assert.equal(timedOut.status, 'timed_out');
    assert.equal(timedOut.cause, 'timeout');
    await delay(7000);
    const original = await journal();
    assert.ok(original.length > 0);
    assert.ok(original.every(effect => !effect.healthy && !effect.response_completed && Date.parse(effect.at) >= due));
    repeatedTimedOutWrite = original.length !== 1;
    assert.ok(Date.now() < due + minute);
    stockRecovered = true;
    const control = await readRun(await readDue(due + minute));
    assert.equal(control.status, 'succeeded');
    const controlEffects = (await journal()).filter(effect => effect.healthy);
    assert.equal(controlEffects.length, 1);
    assert.ok(controlEffects[0].response_completed && Date.parse(controlEffects[0].at) >= due + minute);
    const [first, second] = await Promise.all([timedOut.id, control.id].map(id =>
      api('GET', '/v1/executions/' + id, undefined, 200, readIdentity)));
    assert.equal(first.status, 'timed_out');
    assert.equal(second.status, 'succeeded');
    report.observed.write_timeout = { original: timedOut.id, control: control.id, timed_out_effects: original,
      control_effects: controlEffects, max_calls: 1, max_retries: 0 };
    save();
  } else if (mode === 'upsert_audit') {
    const trial = report.observed.upsert_audit;
    const auditPath = '/v1/audit-log?resource_id=' + scheduleId + '&limit=20';
    const logs = (await api('GET', auditPath)).items;
    const actions = logs.filter(row => ['schedule.created', 'schedule.updated'].includes(row.action))
      .map(row => ({ action: row.action, actor_id: row.actor_id, resource_id: row.resource_id,
        result: row.result, recorded_at: row.created_at }));
    const created = trial.responses.findIndex(row => row.status === 201 && row.body.upsert_status === 'created');
    const updated = trial.responses.findIndex(row => row.status === 200 && row.body.upsert_status === 'updated');
    const sameActions = actions.length === 2 && [
      ['schedule.created', created],
      ['schedule.updated', updated],
    ].every(([action, index]) => index >= 0 && actions.some(row => row.action === action
      && row.actor_id === trial.actors[index] && row.resource_id === scheduleId && row.result === 'success'));
    upsertAuditFailed = created < 0 || updated < 0 || created === updated || !sameActions;
    if (updated >= 0) assert.deepEqual((await readSchedule(readIdentity)).input, trial.responses[updated].body.input);
    const real = await observe(async () => (await executions()).find(row =>
      row.request_source === 'scheduler' && row.status === 'succeeded'), 'actual upserted schedule execution', 80_000);
    const steps = await api('GET', '/v1/executions/' + real.id + '/steps', undefined, 200, readIdentity);
    const value = steps.items.find(row => row.step_key === 'result').output_preview;
    assert.equal(value, input.batch);
    trial.actions = actions;
    trial.execution = { id: real.id, status: real.status, output: value };
    const receipt = await page.context().newPage();
    const readStartedAt = Date.now();
    const response = await receipt.goto(new URL(auditPath, base).href);
    assert.equal(response?.status(), 200);
    logRequest('GET', auditPath, response.status(), readStartedAt, 'Chromium HTTP audit log');
    const reread = await response.json();
    assert.deepEqual(reread.items.filter(row => ['schedule.created', 'schedule.updated'].includes(row.action))
      .map(row => row.action), actions.map(row => row.action));
    await receipt.screenshot({ path: 'evidence/schedule-upsert-audit.png' });
    await receipt.close();
    save();
  } else if (mode === 'timezone_validation') {
    const schedulePath = '/v1/schedules/' + scheduleId;
    const invalid = process.env.QA_BAD_SCHEDULE_ZONE ?? 'Europe/Berln';
    assert.ok(['Europe/Berln', 'Asia/Kathmandú'].includes(invalid));
    assert.throws(() => new Intl.DateTimeFormat('en', { timeZone: invalid }), RangeError);
    const initial = await readRun(await readDue(due));
    assert.equal(initial.status, 'succeeded');
    const response = await api('PUT', schedulePath, { timezone: invalid }, null);
    const persisted = await readSchedule(readIdentity);
    assert.equal(persisted.id, scheduleId);
    assert.equal(persisted.paused, false);
    const invocation = await api('GET', path + '/invocation', undefined, 200, readIdentity);
    const [forecast] = invocation.schedules;
    assert.equal(forecast.state, 'active');
    assert.equal(forecast.cron, cron);
    report.observed.timezone_validation = { invalid, response, persisted, forecast };
    if (response.status >= 400 && response.status < 500) {
      assert.equal(typeof response.body.code, 'string');
      assert.equal(persisted.timezone, 'UTC');
      assert.equal(Date.parse(forecast.next_fire_at), due + minute);
    } else {
      assert.equal(response.status, 200);
      assert.equal(persisted.timezone, invalid);
      assert.equal(forecast.next_fire_at, null);
      timezoneValidationFailed = true;
    }
    const receipt = await page.context().newPage();
    const invocationPath = path + '/invocation';
    const readStartedAt = Date.now();
    const receiptResponse = await receipt.goto(new URL(invocationPath, base).href);
    assert.equal(receiptResponse?.status(), 200);
    logRequest('GET', invocationPath, receiptResponse.status(), readStartedAt, 'Chromium HTTP document');
    assert.equal((await receiptResponse.json()).schedules[0].timezone, persisted.timezone);
    await receipt.screenshot({ path: 'evidence/timezone-edit-readback.png' });
    await receipt.close();
    if (timezoneValidationFailed) {
      await delay(Math.max(0, due + minute + 20_000 - Date.now()));
      assert.deepEqual((await executions()).map(row => row.id), [initial.id]);
      const absent = await history();
      assert.ok(absent.every(row => Date.parse(row.last_due_at) < due + minute));
      report.observed.timezone_validation.suppressed = { due_at: iso(due + minute), time_checked: iso(), history: absent };
      await api('PUT', schedulePath, { timezone: 'Etc/UTC' });
      assert.equal((await readSchedule(readIdentity)).timezone, 'Etc/UTC');
    } else {
      const middle = await readRun(await readDue(due + minute));
      assert.equal(middle.status, 'succeeded');
    }
    const final = await readRun(await readDue(due + 2 * minute));
    assert.equal(final.status, 'succeeded');
    assert.equal(final.step.output, 17);
    report.observed.timezone_validation.recovery_execution_id = final.id;
    save();
  } else if (mode === 'interval_validation') {
    const initial = await observe(async () => (await executions()).find(row =>
      row.request_source === 'scheduler' && row.status === 'succeeded'), 'valid interval control', 85_000);
    const schedulePath = '/v1/schedules/' + scheduleId;
    const rejected = await api('PUT', schedulePath, { cron: 'every:seconds' }, null);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.code, 'bad_request');
    assert.equal((await readSchedule(readIdentity)).cron, cron);
    const suffix = intervalSeconds === 15 ? 'seconds' : '秒';
    const malformed = cron + suffix;
    const attemptedAt = Date.now();
    const response = await api('PUT', schedulePath, { cron: malformed }, null);
    const persisted = await readSchedule(readIdentity);
    assert.equal(persisted.id, scheduleId);
    assert.equal(persisted.paused, false);
    if (response.status === 400) {
      assert.equal(response.body.code, 'bad_request');
      assert.equal(persisted.cron, cron);
    } else {
      assert.equal(response.status, 200);
      assert.equal(persisted.cron, malformed);
      intervalValidationFailed = true;
    }
    const later = await observe(async () => (await executions()).find(row =>
      row.id !== initial.id && row.request_source === 'scheduler' && row.status === 'succeeded'
      && Date.parse(row.created_at) >= attemptedAt), 'real interval after editing', 85_000);
    const result = await api('GET', '/v1/executions/' + later.id + '/steps', undefined, 200, readIdentity);
    assert.equal(result.items.find(row => row.step_key === 'result').output_preview, 17);
    report.observed.interval_validation = { initial_execution_id: initial.id, rejected,
      attempted: { cron: malformed, response }, persisted, later_execution_id: later.id };
    const receipt = await page.context().newPage();
    const listPath = '/v1/schedules?workflow_id=' + draft.workflow_id;
    const readStartedAt = Date.now();
    const receiptResponse = await receipt.goto(new URL(listPath, base).href);
    assert.equal(receiptResponse?.status(), 200);
    logRequest('GET', listPath, receiptResponse.status(), readStartedAt, 'Chromium HTTP document');
    assert.equal((await receiptResponse.json()).schedules[0].cron, persisted.cron);
    await receipt.screenshot({ path: 'evidence/interval-edit-readback.png' });
    await receipt.close();
    save();
  } else if (mode === 'calendar_forecast') {
    const invocationPath = path + '/invocation';
    async function readForecast() {
      const answer = await api('GET', invocationPath, undefined, 200, readIdentity);
      assert.equal(answer.visibility.schedules, true);
      const [entry] = answer.schedules;
      assert.equal(entry.state, 'active');
      assert.equal(entry.cron, forecastCron);
      assert.equal(entry.timezone, timezone);
      return entry;
    }
    const baseline = await readForecast();
    assert.equal(Date.parse(baseline.next_fire_at), due);
    const control = await readRun(await readDue(due));
    assert.equal(control.status, 'succeeded');
    const excludedDate = calendarDate.format(secondForecastDue);
    assert.equal(excludedDate, calendarDate.format(due));
    await api('PUT', '/v1/schedules/' + scheduleId, { input: { skip_dates: [excludedDate] } });
    const persisted = await readSchedule(readIdentity);
    assert.deepEqual(persisted.input, { skip_dates: [excludedDate] });
    const forecast = await readForecast();
    const expected = due + 24 * 60 * minute;
    assert.notEqual(calendarDate.format(expected), excludedDate);
    assert.deepEqual(localParts(expected), localParts(due));
    calendarForecastFailed = Date.parse(forecast.next_fire_at) !== expected;
    const preview = await signIn(personal.plaintext_key);
    const startedAt = Date.now();
    const [previewResponse] = await Promise.all([
      preview.waitForResponse(response => new URL(response.url()).pathname === invocationPath
        && response.request().method() === 'GET' && response.status() === 200),
      (async () => {
        await preview.goto(new URL('/cockpit/workflows/' + draft.workflow_id, base).href);
        const card = preview.getByTestId('workflow-invocation-tab-schedule');
        if (!await card.isVisible()) await preview.getByTestId('workflow-section-use-toggle').click();
        await card.click();
      })(),
    ]);
    logRequest('GET', invocationPath, previewResponse.status(), startedAt, 'Cockpit workflow invocation');
    const browserForecast = (await previewResponse.json()).schedules[0].next_fire_at;
    assert.equal(browserForecast, forecast.next_fire_at);
    const summary = preview.getByTestId('schedule-next-fact');
    await summary.waitFor();
    report.observed.calendar_forecast = { baseline, forecast, expected: iso(expected), excludedDate,
      browser_forecast: browserForecast, cockPit_next_run: await summary.innerText() };
    await preview.screenshot({ path: 'evidence/schedule-forecast.png',
      mask: [preview.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })] });
    await preview.context().close();
    assert.ok(Date.now() < secondForecastDue, 'exclusion and forecast must precede the second due time');
    const skipped = await readDue(secondForecastDue);
    assert.equal(skipped.reason_code, 'calendar_skip_date');
    assert.equal(skipped.execution_id, null);
    assert.deepEqual((await executions()).map(row => row.id), [control.id]);
    report.observed.calendar_forecast.skipped = skipped;
    save();
  } else if (mode === 'interval_exclusion') {
    const interval = intervalSeconds * 1000;
    const boundary = Date.now() + interval * 2 + 10_000;
    assert.equal(calendarDate.format(boundary), input.skip_dates[0]);
    await delay(boundary - Date.now());
    const exclusion = await readSchedule(readIdentity);
    assert.deepEqual(exclusion.input, input);
    assert.equal(exclusion.paused, false);
    const excludedRuns = await executions();
    assert.ok(excludedRuns.every(row => row.request_source === 'scheduler'));
    const excludedHistory = await history();
    intervalExclusionFailed = excludedRuns.length > 0
      || !excludedHistory.some(row => row.state === 'skipped' && row.reason_code === 'calendar_skip_date');
    report.observed.interval_exclusion = { schedule: exclusion, observed_until: iso(), excluded_runs: excludedRuns,
      excluded_history: excludedHistory };
    for (const run of excludedRuns) {
      assert.equal(run.status, 'succeeded');
      const detail = await api('GET', '/v1/executions/' + run.id, undefined, 200, readIdentity);
      assert.equal(detail.request_source, 'scheduler');
    }
    const removalStartedAt = Date.now();
    await api('PUT', '/v1/schedules/' + scheduleId, { input: {} });
    const enabled = await readSchedule(readIdentity);
    assert.deepEqual(enabled.input, {});
    assert.equal(enabled.id, exclusion.id);
    const prior = new Set(excludedRuns.map(row => row.id));
    const control = await observe(async () => (await executions()).find(row =>
      !prior.has(row.id) && row.request_source === 'scheduler' && row.status === 'succeeded'
      && Date.parse(row.created_at) >= removalStartedAt), 'real allowed interval', 65_000);
    const result = await api('GET', '/v1/executions/' + control.id + '/steps', undefined, 200, readIdentity);
    assert.equal(result.items.find(item => item.step_key === 'result').output_preview, 17);
    report.observed.interval_exclusion.control = { schedule: enabled, execution_id: control.id, removal_started_at: iso(removalStartedAt) };
    save();
  } else if (mode === 'timeout_attention') {
    const bySubject = body => body.items.filter(item => item.subject?.id === draft.workflow_id);
    const attention = async () => bySubject(await api('GET', '/v1/attention', undefined, 200, readIdentity));
    assert.deepEqual(await attention(), []);
    async function reopenOverview(file) {
      const overview = await signIn(personal.plaintext_key);
      await overview.getByTestId('nav-overview').filter({ visible: true }).first().click();
      const startedAt = Date.now();
      const [response] = await Promise.all([
        overview.waitForResponse(response => new URL(response.url()).pathname === '/v1/attention'
          && response.request().method() === 'GET' && response.status() === 200),
        overview.reload(),
      ]);
      logRequest('GET', '/v1/attention', response.status(), startedAt, 'Cockpit Overview');
      const items = bySubject(await response.json());
      await overview.getByText('Needs you', { exact: true }).filter({ visible: true }).first().waitFor();
      const card = overview.getByTestId(/^attention-item-\d+$/).filter({ hasText: 'Synthetic scheduled stock check' });
      if (items.length) await card.first().waitFor();
      const matches = await card.count();
      await overview.screenshot({ path: file,
        mask: [overview.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })] });
      await overview.context().close();
      return { items, matches };
    }
    const target = await readRun(await readDue(due));
    assert.equal(target.status, 'timed_out');
    assert.equal(target.cause, 'timeout');
    await observe(() => report.observed.receiver.some(receipt => !receipt.recovered
      && receipt.response_completed === false && Date.parse(receipt.at) >= due),
    'receiver saw scheduled timeout close before response', 10_000);
    await delay(5000);
    const timeoutMember = await attention();
    const timeoutCockpit = await reopenOverview('evidence/timeout-overview.png');
    assert.ok(Date.now() < due + minute);
    timeoutMissingFromAttention = !timeoutMember.some(row => row.class === 'failing')
      || !timeoutCockpit.items.some(row => row.class === 'failing') || timeoutCockpit.matches === 0;
    report.observed.timeout_attention = { timeout: { member: timeoutMember, cockpit: timeoutCockpit } };
    stockRecovered = true;
    save();
    const control = await readRun(await readDue(due + minute));
    assert.equal(control.status, 'failed');
    assert.equal(control.cause, 'auth_failed');
    const member = await observe(async () => {
      const items = await attention();
      return items.some(row => row.class === 'failing') ? items : null;
    }, 'positive attention control', 40_000);
    const cockpit = await reopenOverview('evidence/timeout-overview-control.png');
    assert.ok(cockpit.items.some(row => row.class === 'failing'));
    assert.equal(cockpit.matches, 1);
    report.observed.timeout_attention.control = { member, cockpit };
    save();
  } else if (mode === 'timeout_remedy') {
    const row = await readDue(due);
    const run = await readRun(row);
    assert.equal(row.run_outcome, 'failed');
    assert.equal(run.cause, 'timeout');
    await observe(() => report.observed.receiver.some(receipt => !receipt.recovered
      && receipt.response_completed === false && Date.parse(receipt.at) >= due),
    'receiver saw the scheduled call close without a response', 10_000);
    assert.deepEqual((await executions()).map(item => item.id), [run.id]);
    save();
  } else if (mode === 'fast') {
    const timely = await observe(async () => (await executions())
      .find(item => item.request_source === 'scheduler' && item.status === 'succeeded'), 'on-time control run', 200_000);
    report.observed.timely = { id: timely.id, at: timely.created_at, history: await history() };
    assert.deepEqual(report.observed.timely.history, []);
    await stopEngine();
    const stoppedAt = Date.now();
    const interval = intervalSeconds * 1000;
    const checks = [];
    for (const period of [1, 2, 3]) {
      await delay(Math.max(0, stoppedAt + period * interval - Date.now()));
      const check = { at: iso(), ready: await ready() };
      assert.equal(check.ready, false);
      checks.push(check);
    }
    report.observed.downtime = { stopped_at: iso(stoppedAt), interval_seconds: intervalSeconds, checks };
    const restartingAt = Date.now();
    assert.ok(restartingAt - stoppedAt >= 3 * interval);
    await startEngine();

    const resumed = await observe(async () => {
      const rows = (await executions()).filter(item => item.request_source === 'scheduler'
        && item.status === 'succeeded' && Date.parse(item.created_at) >= restartingAt);
      return rows.length >= 2 ? rows : null;
    }, 'two genuine scheduler executions after restart');
    const resumedHistory = await history();
    const catchUp = resumedHistory.find(item => item.state === 'ran_late');
    if (catchUp) assert.ok(resumed.some(item => item.id === catchUp.execution_id));
    else assert.deepEqual(resumedHistory, []);
    missingFastHistory = !catchUp;
    report.observed.post_restart = {
      restarting_at: iso(restartingAt),
      executions: resumed.map(item => ({ id: item.id, status: item.status, created_at: item.created_at })),
      history: resumedHistory,
    };
    const first = resumed.at(-1);
    const { items } = await api('GET', '/v1/executions/' + first.id + '/steps');
    const output = items.find(item => item.step_key === 'result')?.output_preview;
    assert.equal(output, 17);
    report.observed.post_restart.output = output;
    save();
  } else if (mode === 'causes') {
    for (const [index, cause] of ['driver_error', 'driver_error', 'auth_failed'].entries()) {
      const row = await readDue(firstDue + index * minute);
      assert.ok(row.execution_id, JSON.stringify(row));
      const run = await readRun(row);
      assert.equal(run.status, 'failed');
      assert.equal(run.cause, cause);
      assert.equal(run.error_code, 'http_4xx');
    }
    const target = await readDue(firstDue + 3 * minute);
    report.observed.fourth_due = target;
    if (target.execution_id) {
      assert.equal((await readRun(target)).status, 'succeeded');
      assert.ok(report.observed.receiver.some(receipt => receipt.due_index === 3 && receipt.status === 200));
    } else {
      assert.equal(target.state, 'skipped');
      assert.equal(target.reason_code, 'failure_backoff');
      assert.equal((await executions()).length, 3);
      assert.ok(!report.observed.receiver.some(receipt => receipt.due_index === 3));
      causeBackoff = target;
    }
    save();
  } else {
    const expected = ['failed', 'failed', 'succeeded', 'failed', 'failed', 'succeeded'];
    for (const [index, status] of expected.entries()) {
      const expectedDue = firstDue + index * minute;
      const row = await readDue(expectedDue);
      assert.ok(row.execution_id, JSON.stringify(row));
      const run = await readRun(row);
      assert.equal(run.status, status);
      assert.equal(row.state, 'ran');
      await delay(2000);
      const receipts = report.observed.receiver.filter(receipt => receipt.due_index === index);
      const requestStep = (await api('GET', '/v1/executions/' + run.id + '/steps')).items
        .find(item => item.step_key === 'result');
      report.observed.request_boundary = {
        execution_id: run.id, max_calls: 1, max_retries: 0,
        step_retry_count: requestStep?.retry_count, receipts,
      };
      if (receipts.length !== 1) {
        report.status = 'failed';
        throw new Error('Expected exactly one receiver request for the scheduled occurrence, got ' + receipts.length);
      }

      assert.ok(report.observed.receiver.some(receipt => receipt.due_index === index
        && receipt.available === (status === 'succeeded')));
      if (status === 'succeeded') assert.equal(run.step?.output, 17);
    }
    const failures = report.observed.outcomes.filter(run => run.status === 'failed');
    assert.equal(new Set(failures.map(run => run.cause ?? run.error_code)).size, 1);
    assert.ok(failures[0].cause ?? failures[0].error_code);
    assert.equal((await readSchedule()).paused, false);
    assert.equal((await executions()).length, expected.length);
  }

  if (mode === 'calendar_german' || mode === 'late_threshold') {
    report.status = localizedCalendarMismatch || lateThresholdMismatch ? 'failed' : 'passed';
    if (report.status === 'failed') process.exitCode = 1;
    break journey;
  }
  await page.context().close();
  const reopened = await signIn(personal.plaintext_key);
  await reopened.goto(new URL('/cockpit/workflows/' + draft.workflow_id, base).href);
  await reopened.getByRole('tab', { name: 'Schedule', exact: true }).click();
  const section = reopened.getByTestId('schedule-history');
  const target = report.observed.outcomes.at(-1);
  const openRun = target ? section.getByTestId('schedule-occurrence-open-' + target.occurrence.id) : null;
  if (openRun) await openRun.waitFor();
  if (causeBackoff) {
    await section.getByTestId('schedule-occurrence-skipped').getByText(/repeated failures/i).waitFor();
  }
  if (mode === 'interval_exclusion') {
    if (intervalExclusionFailed && report.observed.interval_exclusion.excluded_history.length === 0)
      await section.getByText('No occurrences yet.').waitFor();
    if (!intervalExclusionFailed)
      await section.getByTestId('schedule-occurrence-skipped').getByText(/this day is excluded/i).waitFor();
  }
  if (missingFastHistory) await section.getByText('No occurrences yet.').waitFor();
  if (mode === 'pagination') {
    await section.getByTestId('schedule-occurrence-skipped').getByText(/this day is excluded/i).waitFor();
  }
  if (mode === 'pause_hold') {
    await section.getByText(/On hold: the run is missing input/i).first().waitFor();
  }
  if (calendarSkip) {
    await section.getByTestId('schedule-occurrence-skipped').getByText(/this day is excluded/i).waitFor();
  }
  report.observed.reopened_history = await section.innerText();
  let miscount = false;
  if (mode === 'merged') {
    const row = section.getByTestId('schedule-occurrence-late').filter({ has: reopened.getByTestId('schedule-occurrence-open-' + target.occurrence.id) });
    const text = await row.innerText();
    const displayed = Number(/Stands for (\d+) scheduled time/.exec(text)?.[1]);
    assert.ok(Number.isInteger(displayed));
    report.observed.covers = { expected: missedTimes, displayed, text };
    miscount = displayed !== missedTimes;
    if (miscount) assert.equal(displayed, target.occurrence.skipped_count);
  }
  const mask = [reopened.getByText('scheduler@example.test', { exact: false }).filter({ visible: true })];
  await reopened.screenshot({ path: 'evidence/reopened-history.png', mask });
  if (openRun) {
    const detailStartedAt = Date.now();
    const [detailResponse] = await Promise.all([
      reopened.waitForResponse(response =>
        new URL(response.url()).pathname === '/v1/executions/' + target.id),
      openRun.click(),
    ]);
    logRequest('GET', '/v1/executions/' + target.id, detailResponse.status(), detailStartedAt, 'reopened Cockpit');
    assert.equal(detailResponse.status(), 200);
    assert.equal((await detailResponse.json()).id, target.id);
    report.observed.reopened_execution = target.id;
  }
  if (offsetResponse?.failed) {
    const inspected = await reopened.context().newPage();
    const startedAt = Date.now();
    const response = await inspected.goto(new URL(offsetResponse.route, base).href);
    assert.equal(response?.status(), offsetResponse.status);
    logRequest('GET', offsetResponse.route, response.status(), startedAt, 'Chromium HTTP document');
    if (offsetResponse.code) {
      const visible = await inspected.locator('body').innerText();
      assert.ok(visible.includes(offsetResponse.code));
    }
    await inspected.screenshot({ path: 'evidence/offset-response.png' });
  }
  if (mode === 'timeout_remedy') {
    const notice = reopened.getByTestId('run-detail-cause');
    const button = notice.getByTestId('run-detail-cause-remedy');
    const label = (await button.innerText()).trim();
    report.observed.timeout_action = { label, notice: await notice.innerText() };
    await reopened.screenshot({ path: 'evidence/timeout-action.png', mask });
    const rerunPath = '/v1/executions/' + target.id + '/rerun';
    let retried;
    if (label !== 'Try again') {
      assert.equal(label, 'Fix it in the chat');
      await Promise.all([
        reopened.waitForURL(url => url.pathname === '/cockpit/chat/new'),
        button.click(),
      ]);
      report.observed.timeout_action.destination = new URL(reopened.url()).pathname;
      await reopened.screenshot({ path: 'evidence/timeout-action-destination.png', mask });
      assert.deepEqual((await executions()).map(item => item.id), [target.id]);
      wrongTimeoutAction = true;
      stockRecovered = true;
      retried = await api('POST', rerunPath, { async: true }, 202);
    } else {
      stockRecovered = true;
      const startedAt = Date.now();
      const [response] = await Promise.all([
        reopened.waitForResponse(response => response.request().method() === 'POST'
          && new URL(response.url()).pathname === rerunPath),
        button.click(),
      ]);
      assert.ok([200, 202].includes(response.status()));
      logRequest('POST', rerunPath, response.status(), startedAt, 'Cockpit run notice');
      retried = await response.json();
    }
    const retry = await observe(async () => {
      const item = await api('GET', '/v1/executions/' + retried.execution_id, undefined, 200, readIdentity);
      return item.status === 'succeeded' ? item : null;
    }, 'successful retry control');
    assert.equal(retry.parent_execution_id, target.id);
    assert.notEqual(retry.id, target.id);
    const done = await api('GET', '/v1/executions/' + retry.id + '/steps', undefined, 200, readIdentity);
    const step = done.items.find(row => row.step_key === 'result');
    assert.equal(step.status, 'succeeded');
    assert.ok(report.observed.receiver.some(receipt => receipt.recovered && receipt.response_completed));
    report.observed.retry_control = { execution_id: retry.id, parent_execution_id: target.id, status: retry.status };
  }
  report.status = causeBackoff || miscount || missingFastHistory || executedExcludedDay
    || lostHistoryRow || offsetResponse?.failed || pauseRefused || wrongTimeoutAction || intervalExclusionFailed || timeoutMissingFromAttention || calendarForecastFailed || intervalValidationFailed || timezoneValidationFailed || upsertAuditFailed || repeatedTimedOutWrite || editChangedCadence || editLostDateExclusion || revisionLostInput ? 'failed' : 'passed';
  if (report.status === 'failed') process.exitCode = 1;
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  for (const id of [scheduleId, controlScheduleId].filter(Boolean)) {
    if (!await ready()) break;
    try { await api('DELETE', '/v1/schedules/' + id, undefined, 200); }
    catch (error) { report.observed.schedule_cleanup = String(error); }
  }
  if (browser) await browser.close();
  if (receiver) await new Promise(resolve => receiver.close(resolve));
  await stopEngine();
  report.finished_at = iso();
  save();
}
