import {stepHeader} from './scan.mjs';
import {controlWorkflowSteps, createLedger, inputSchema, modelWorkflowSteps, receive} from './receiver.mjs';
import {observeBrowserStartup} from '../../lib/browser-readiness.mjs';
import {timeoutSummary} from './observation.mjs';
import {modelStep, localGateway, splitLedger, checkedUsage} from './model-step.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {appendFileSync, readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';

const base = process.env.QA_BASE;
const output = process.env.QA_SPEND_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(process.env.QA_SPEND_POSTGRES, /^subkit-monthly-spend-[a-z0-9]+-postgres-1$/);
const record = (event, value) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...value}) + '\n');
const ledger = createLedger();
const counts = {
  get model() { return readFileSync('model-calls', 'utf8').split('\n').filter(Boolean).length; },
  get prepare() { return ledger.totals.prepare; },
  get finished() { return ledger.totals.finished; },
  get control() { return ledger.totals.control; },
};
const gateway = localGateway(readFileSync('model-port', 'utf8'));
const model = gateway.verify_model;
let gatewayId, tenantId;
const catalogErrors = {};
const unmarked = [];
const fixture = createServer(async (req, res) => {
  const send = (status, value) => {
    res.writeHead(status, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(value));
  };
  // Steps call /<step>/<run> for a run the journey issued. Static paths such as
  // the scheduled endpoint-contract scan's probes and tags the journey never
  // issued are not workflow effects and never count (#1530).
  const received = receive(ledger, {method: req.method, url: req.url, marker: req.headers[stepHeader]});
  if (received.kind === 'ignored') {
    record('fixture-ignored', {method: req.method, route: hide(req.url)});
    return send(404, {code: 'unsupported_fixture_route'});
  }
  if (received.kind === 'unissued') {
    record('fixture-unissued', {name: received.name});
    return send(404, {code: 'unissued_fixture_run'});
  }
  if (received.kind === 'unmarked') {
    const parsed = {name: received.name, run: received.run, absent: received.absent};
    unmarked.push({...parsed, at: Date.now()});
    record('fixture-unmarked', parsed);
    return send(404, {code: 'unmarked_fixture_request'});
  }
  record('fixture-step', received.step);
  send(200, {ok: true, step: received.step.name});
});
await new Promise(resolve => fixture.listen(0, '127.0.0.2', resolve));
const ordinaryReceiver = 'http://127.0.0.2:' + fixture.address().port;
const budgetPath = '/v1/workspace/spend-limit';
let browser, admin, member;
const hide = value => String(value).replace(/\x1b\[[0-9;]*m/g, '').replaceAll(/[a-f0-9-]{36}/g, ':id').replaceAll(/127\.0\.0\.[12]:\d+/g, 'loopback').replaceAll(/\b[\w.-]+@subkit-qa\.example\b/g, '[synthetic email]');

async function api(method, path, {key = admin, body, want, environment} = {}) {
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: {'content-type': 'application/json', ...(key && {authorization: 'Bearer ' + key}),
      ...(environment && {'x-subkit-environment': environment})},
    ...(body !== undefined && {body: JSON.stringify(body)}),
  });
  const data = await response.json().catch(() => ({}));
  record('http', {method, route: hide(path), status: response.status, code: data.code, detail: response.ok ? undefined : hide(data.message ?? data.error ?? '').slice(0,500)});
  if (want !== undefined) assert.equal(response.status, want, method + ' ' + hide(path) + ' ' + data.code);
  return data;
}
let lastDetail;
function reportTimeout() {
  let rows = [];
  let events = [];
  try {
    if (lastDetail) rows = sql(`SELECT coalesce(jsonb_agg(jsonb_build_object('key',step_key,'status',status,'code',error->>'code') ORDER BY step_index),'[]') FROM execution_steps WHERE execution_id='${lastDetail.id}'`);
  } catch { console.error('step readback unavailable'); }
  try { events = readFileSync('provider-events', 'utf8').trim().split('\n'); }
  catch { console.error('provider readback unavailable'); }
  console.error(timeoutSummary(lastDetail?.value, rows, events));
  console.error('model-calls=' + counts.model + ' prepare=' + counts.prepare + ' finished=' + counts.finished);
}
async function waitFor(read, matches, description, timeout = 22000) {
  lastDetail = undefined;
  const limit = Date.now() + timeout;
  while (Date.now() < limit) {
    const value = await read();
    if (matches(value)) return value;
    await sleep(400);
  }
  try { reportTimeout(); } catch { console.error('timeout readback unavailable'); }
  throw new Error('Timeout observing ' + description);
}
function sql(query) {
  return JSON.parse(execFileSync('docker', ['exec', '-i', process.env.QA_SPEND_POSTGRES,
    'psql', '-X', '-qAt', '-U', 'subkit', '-d', 'subkit', '-v', 'ON_ERROR_STOP=1'],
  {input: 'BEGIN READ ONLY;\n' + query + '\nROLLBACK;', encoding: 'utf8'}).trim());
}
function stepCounts(id) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  return sql(`SELECT coalesce(jsonb_object_agg(step_key,n),'{}') FROM
    (SELECT step_key,count(*) AS n FROM execution_steps WHERE execution_id='${id}' AND status='succeeded' GROUP BY step_key) t;`);
}
function usage(phase) {
  const entries = sql(`SELECT coalesce(jsonb_agg(t ORDER BY t.id),'[]') FROM
    (SELECT id, tenant_id, cache_read_tokens, cache_creation_tokens, audio_seconds,
      execution_id, flow, model, prompt_tokens, completion_tokens, total_tokens, result,
      created_at, connection_id, latency_ms, error='llm_spend_limit_reached' AS spend_refusal,
      connection_cost IS NULL AS unpriced, connection_cost->>'price_source' AS source,
      connection_cost->>'currency' AS currency, connection_cost->'amount' AS amount
     FROM llm_usage) t;`);
  const {rows, catalogErrors: count} = splitLedger(entries, tenantId, gatewayId, model);
  catalogErrors[phase] = count;
  const unexpected = rows.filter(row => row.result === 'error');
  const catalog = unexpected.filter(row => row.flow === 'catalog_describe').length;
  const workflow = unexpected.filter(row => row.flow === 'workflow_step').length;
  if (count || unexpected.length) console.error('ledger=' + phase + ' unbilledCatalogErrors=' + count +
    ' unexpectedCatalog=' + catalog + ' workflowErrors=' + workflow + ' otherErrors=' + (unexpected.length - catalog - workflow));
  assert.ok(rows.every(row => row.tenant_id === tenantId));
  const work = checkedUsage(rows, phase, gatewayId, model);
  record('usage-ledger', {phase, rows});
  return work;
}
async function login(key, phase) {
  const context = await browser.newContext({locale: 'en-US', timezoneId: 'UTC', viewport: {width: 1440, height: 960}});
  const page = await context.newPage();
  const startup = observeBrowserStartup(page, new URL(base).origin);
  const receipt = {};
  const method = page.getByTestId('auth-provider-api-key').filter({visible: true});
  try {
    await page.goto(base, {waitUntil: 'domcontentloaded'});
    await startup(() => method.waitFor({timeout: 30000}), receipt);
  } finally {
    const observation = receipt.startup;
    const scriptLimited = observation?.failures.some(f => f.type === 'script' && f.status === 429) ?? false;
    const recovered = observation?.recoveredAfterReload === true;
    record('login-startup', {phase, observed: !!observation, scriptLimited, recovered});
    if (observation) console.error('login=' + phase + ' script429=' + scriptLimited + ' recovered=' + recovered);
  }
  await method.click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type="submit"]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({visible: true}).first();
  const navigation = page.getByTestId('nav-settings').filter({visible: true}).first();
  await navigation.or(skip).first().waitFor({timeout: 12000});
  if (await skip.isVisible()) await skip.click();
  const session = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    return {status: response.status, csrf: (await response.json()).csrf_token};
  });
  assert.equal(session.status, 200);
  return {page, context, csrf: session.csrf};
}
async function approve(session, workflow) {
  const path = '/v1/workflows/' + workflow.id;
  const preview = await api('GET', path + '/versions/' + workflow.current_version_id +
    '/authority-preview?environment=dev', {want: 200});
  const receipt = await session.page.evaluate(async ({path, csrf, body}) => {
    const response = await fetch(path, {method: 'POST', headers: {'x-subkit-csrf': csrf,
      'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const value = await response.json();
    return {http: response.status, id: value.id, code: value.code};
  }, {path: path + '/execution-authorities', csrf: session.csrf, body: {
    workflow_version_id: workflow.current_version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from,
    valid_until: new Date(Date.now() + 1800000).toISOString(), max_runs: 10, start_run: false,
  }});
  record('approval', {workflow: workflow.slug, ...receipt});
  assert.equal(receipt.http, 201);
  return receipt.id;
}
async function budgetPage(page) {
  await page.getByTestId('nav-settings').filter({visible: true}).first().press('Enter');
  await page.getByTestId('settings-area-nav').filter({visible: true}).first().waitFor();
  const entry = page.getByTestId('settings-area-nav-usage').filter({visible: true}).first();
  if (await entry.isVisible()) await entry.click();
  else {
    await page.getByTestId('nav-usage').filter({visible: true}).first().click();
    await page.getByTestId('usage-settings-menu').filter({visible: true}).first().click();
    await page.getByTestId('usage-menu-budget').filter({visible: true}).first().click();
  }
  await page.getByTestId('us-spend').waitFor({timeout: 12000});
}
function matchesRestoredBudget(meter, visible) {
  const clean = text => text.replace(/\s+/g, ' ').trim();
  const label = clean(meter.text);
  return meter.value === 42 && meter.max === 50 &&
    ['$42.00 of $50.00', '42,00 $ von 50,00 $'].includes(label) &&
    clean(visible).split(' · ')[0] === label;
}
async function uiLimit(page, amount) {
  await page.getByTestId('us-spend-raise').click();
  const changed = page.waitForResponse(response => response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === budgetPath);
  await page.getByTestId('us-spend-choice-' + amount).click();
  const response = await changed;
  const data = await response.json();
  record('budget-ui-update', {http: response.status(), amount, spent: data.spent_usd, state: data.state});
  assert.equal(response.status(), 200);
  assert.equal(data.limit_usd, amount);
}
const readBudget = () => api('GET', budgetPath, {want: 200});
let requestNumber = 0;
// Every run has its own tag, so the receiver counts its effects per run.
const runPrefix = 'spend-' + Date.now().toString(36) + '-';
async function run(workflow, authority, tag) {
  const value = await api('POST', '/v1/executions', {key: member, environment: 'dev', want: 202,
    body: {source: 'saved', workflow_id: workflow.id, execution_authority_id: authority, input: ledger.issue(runPrefix + tag), request_source: 'api', idempotency_key: 'spend-fixture-' + (++requestNumber), async: true}});
  assert.match(value.execution_id, /^[a-f0-9-]{36}$/);
  return value.execution_id;
}
async function detail(id) {
  assert.match(id, /^[a-f0-9-]{36}$/);
  const value = await api('GET', '/v1/executions/' + id, {key: member, want: 200});
  lastDetail = {id, value};
  return value;
}
const perRun = () => ({first: ledger.run(runPrefix + 'first'), parked: ledger.run(runPrefix + 'parked'),
  control: ledger.run(runPrefix + 'control')});
const modelCalls = (rows, id) => rows.filter(row => row.execution_id === id).length;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const state = value => ({status: value.status, waiting_reason: value.waiting_reason, error: value.error?.code,
  execution_id: value.execution_id ?? value.id});
let failed = false;
function goal(id, expected, actual, passed) {
  record('goal', {id, expected, actual, status: passed ? 'passed' : 'failed'});
  failed ||= !passed;
}
try {
  const boot = await api('POST', '/v1/bootstrap/complete', {key: null, want: 200, body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'finance@subkit-qa.example',
    tenant_name: 'Synthetic workspace spend',
  }});
  const issueKey = (owner, label, key) => api('POST', '/v1/identity/api-keys', {key, want: 201,
    body: {owner_kind: 'user', owner_id: owner, name: label, expires_at: new Date(Date.now() + 3600000).toISOString()}});
  admin = (await issueKey(boot.user_id, 'Finance owner', boot.api_key)).plaintext_key;
  const user = await api('POST', '/v1/identity/users', {want: 201, body: {
    email: 'operator@subkit-qa.example', display_name: 'Synthetic operator', role: 'member', invite: {},
  }});
  await api('POST', '/v1/identity/invites/redeem', {key: null, want: 200,
    body: {token: user.invite.plaintext_token}});
  member = (await issueKey(user.id, 'Ordinary workflow operator', admin)).plaintext_key;
  const identity = await api('GET', '/v1/identity/whoami', {key: member, want: 200});
  assert.equal(identity.id, user.id);
  assert.equal(identity.role_name, 'member');
  record('operator-role', {kind: identity.kind, role: identity.role_name});
  await api('PUT', '/v1/settings/egress.mode', {want: 200, body: {value: 'permissive'}});
  await api('PUT', '/v1/settings/tokens.currency?tenant=' + boot.tenant_id, {want: 200, body: {value: 'USD'}});
  await api('PUT', '/v1/settings/tokens.prices?tenant=' + boot.tenant_id, {want: 200,
    body: {value: [{model, input_per_mtok: 0, output_per_mtok: 21}]}});
  const connection = await api('POST', '/v1/settings/ai/connections', {want: 201, body: gateway});
  tenantId = boot.tenant_id;
  gatewayId = connection.id;
  assert.equal(connection.base_url, gateway.base_url);
  assert.equal(connection.preset_id, gateway.preset_id);
  assert.equal(connection.last_test_result?.model, model);
  await api('PUT', '/v1/settings/ai/roles/background', {want: 200,
    body: {targets: [{connection_id: gatewayId, model}]}});
  const route = sql("SELECT jsonb_agg(jsonb_build_array(c.id,c.kind,c.base_url,c.preset_id,r.model)) " +
    "FROM llm_role_routes r JOIN llm_connections c ON c.id=r.connection_id WHERE r.role='background';");
  assert.deepEqual(route, [[gatewayId, gateway.kind, gateway.base_url, gateway.preset_id, model]]);
  assert.deepEqual(usage('setup'), []);
  assert.equal(counts.model, 0);
  record('model-route', {role: 'background', local: true, preset: gateway.preset_id, model});
  const ordinaryConnector = await api('POST', '/v1/connectors', {want: 201, body: {
    name: 'Synthetic non-model steps', slug: 'monthly-work-control', driver: 'http',
    environment: 'dev', base_url: ordinaryReceiver, auth_type: 'none',
  }});
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM_EXECUTABLE ?? process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const setup = await login(admin, 'setup');
  await budgetPage(setup.page);
  await uiLimit(setup.page, 20);
  const baseline = await readBudget();
  assert.deepEqual([baseline.limit_usd, baseline.currency, baseline.spent_usd], [20, 'USD', 0]);
  const workflow = await api('POST', '/v1/workflows', {want: 201, body: {
    name: 'Synthetic monthly model work', slug: 'monthly-model-work', input_schema: inputSchema,
    steps: modelWorkflowSteps({stepConnector: ordinaryConnector.id, modelStep}),
  }});
  const control = await api('POST', '/v1/workflows', {want: 201, body: {
    name: 'Non-model budget control', slug: 'non-model-budget-control', input_schema: inputSchema,
    steps: controlWorkflowSteps({stepConnector: ordinaryConnector.id}),
  }});
  const authority = await approve(setup, workflow);
  const controlAuthority = await approve(setup, control);
  const first = await run(workflow, authority, 'first');
  await waitFor(() => detail(first), value => value.status === 'succeeded', 'first execution success');
  const reached = await waitFor(readBudget, value => value.state === 'reached', 'priced spend posted');
  const initialUsage = usage('threshold');
  record('threshold', {budget: reached, counts: {...counts}, usage: initialUsage});
  assert.equal(reached.spent_usd, 21);
  assert.equal(counts.model, 1);
  assert.equal(initialUsage.length, 1);
  assert.equal(initialUsage[0].execution_id, first);
  const pending = await run(workflow, authority, 'parked');
  assert.notEqual(pending, first);
  const waiting = await waitFor(() => detail(pending), value => value.waiting_reason === 'budget', 'durable parked execution');
  const before = {...counts};
  const beforeRuns = perRun();
  const waitingSteps = stepCounts(pending);
  await sleep(1500);
  const stillWaiting = await detail(pending);
  const unchangedWhileParked = same({...counts}, before) && same(perRun(), beforeRuns);
  const parkedUsage = usage('parked');
  goal('workspace-monthly-spend-park', 'After $21 synthetic spend against $20, the next run parks before invoking the provider',
    {budget: reached, waiting: state(waiting), reread: state(stillWaiting), counts: before, runs: beforeRuns, waitingSteps, initialUsage, parkedUsage},
    parkedUsage.length === 1 && parkedUsage[0].execution_id === first &&
      modelCalls(parkedUsage, first) === 1 && modelCalls(parkedUsage, pending) === 0 &&
      same(beforeRuns.first, {prepare: 1, finished: 1, control: 0}) &&
      same(beforeRuns.parked, {prepare: 1, finished: 0, control: 0}) &&
      same(beforeRuns.control, {prepare: 0, finished: 0, control: 0}) &&
      waiting.status === 'queued' && stillWaiting.status === 'queued' && stillWaiting.waiting_reason === 'budget' && before.model === 1 &&
      waitingSteps.prepare === 1 && !waitingSteps.ask && !waitingSteps.finished && before.prepare === 2 && before.finished === 1 && before.control === 0 && unchangedWhileParked);
  const noModel = await run(control, controlAuthority, 'control');
  const controlDone = await waitFor(() => detail(noModel), value => value.status === 'succeeded', 'non-model control');
  const controlRuns = perRun();
  const controlUsage = usage('control');
  goal('workspace-monthly-spend-non-model-control', 'A separate non-model work item completes while the workspace limit is reached',
    {execution: state(controlDone), counts: {...counts}, runs: controlRuns, usage: controlUsage},
    same(controlRuns.control, {prepare: 0, finished: 0, control: 1}) && same(controlRuns.first, beforeRuns.first) &&
      same(controlRuns.parked, beforeRuns.parked) && counts.control === 1 && counts.model === 1 &&
      modelCalls(controlUsage, noModel) === 0 && modelCalls(controlUsage, pending) === 0);
  await setup.context.close();
  const recovery = await login(admin, 'recovery');
  await budgetPage(recovery.page);
  await recovery.page.getByTestId('us-spend').screenshot({path: output + '/budget-reached.png'});
  await uiLimit(recovery.page, 50);
  const done = await waitFor(() => detail(pending), value => value.status === 'succeeded', 'automatic continuation, same execution');
  const steps = stepCounts(pending);
  const after = await waitFor(readBudget, value => value.spent_usd === 42, 'second priced usage row');
  await recovery.context.close();
  const reopened = await login(admin, 'reopened');
  await budgetPage(reopened.page);
  const panel = reopened.page.getByTestId('us-spend').locator('[data-slot="meter"]');
  const meter = await panel.locator('meter').evaluate(node => ({
    value: node.value, max: node.max, text: node.textContent.trim(),
  }));
  const visible = await panel.locator('span.tabular-nums').filter({visible: true}).innerText();
  const matchesBudget = matchesRestoredBudget(meter, visible);
  await reopened.page.getByTestId('us-spend').screenshot({path: output + '/budget-restored.png'});
  const reread = await detail(pending);
  const browserRead = await reopened.page.evaluate(async id => {
    const response = await fetch('/v1/executions/' + id);
    const data = await response.json();
    return {http: response.status, status: data.status, waiting_reason: data.waiting_reason};
  }, pending);
  const audits = sql("SELECT coalesce(jsonb_agg(action ORDER BY ts),'[]') FROM audit_log WHERE action LIKE '%spend_limit%' OR action='execution.budget_parked';");
  const rows = usage('resumed');
  const runs = perRun();
  goal('workspace-monthly-spend-raise-and-resume', 'A finance owner raises the budget in Cockpit. The same run completes once without replaying its earlier step and the new limit survives a fresh session',
    {resumed: state(done), reopenedRun: state(reread), freshBrowserRun: browserRead, budget: after, visibleLimit: visible, meter,
      counterDeltas: {model: counts.model - before.model, prepare: counts.prepare - before.prepare,
        finished: counts.finished - before.finished}, counts: {...counts}, runs, unmarked, steps, usage: rows, audits, catalogErrors},
    unmarked.length === 0 && counts.control === 1 && browserRead.http === 200 && browserRead.status === 'succeeded' && !browserRead.waiting_reason &&
      reread.status === 'succeeded' && !reread.waiting_reason && after.limit_usd === 50 &&
      matchesBudget && counts.model === 2 && counts.prepare === before.prepare &&
      counts.finished === before.finished + 1 && steps.prepare === 1 && steps.ask === 1 && steps.finished === 1 &&
      same(runs.first, beforeRuns.first) && same(runs.parked, {prepare: 1, finished: 1, control: 0}) &&
      same(runs.control, {prepare: 0, finished: 0, control: 1}) &&
      modelCalls(rows, first) === 1 && modelCalls(rows, pending) === 1 && modelCalls(rows, noModel) === 0 &&
      rows.length === 2 && rows[0].execution_id === first && rows[1].execution_id === pending &&
      rows.every(row => row.flow === 'workflow_step' && row.result === 'success' && row.completion_tokens === 1000000) &&
      audits.filter(action => action === 'workspace.spend_limit_changed').length === 2 &&
      audits.filter(action => action === 'execution.budget_parked').length === 1);
} catch (error) {
  record('interrupted', {reason: hide(error.message)});
  throw error;
} finally {
  await browser?.close();
  fixture.close();
}
if (failed) process.exitCode = 1;
