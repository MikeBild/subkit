import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const base = env.QA_BASE;
const output = env.QA_FIRST_OUTPUT;
const oldName = 'Synthetic Confidential Recovery QA';
const results = { release: JSON.parse(env.QA_RELEASE).tag, engine: env.QA_FIRST_ENGINE_SHA,
  cli: env.QA_FIRST_CLI_SHA, machine: env.QA_FIRST_MACHINE_SHA };
const secrets = [env.QA_FIRST_BOOTSTRAP, env.QA_REJECTED_KEY, env.QA_ACCEPTED_KEY];
let browser, owner;
let stage = 'bootstrap';

async function api(path, status, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const json = await response.json();
  assert.equal(response.status, status, method + ' ' + path + ' ' + (json.code ?? ''));
  return json;
}
async function keyFor(ownerId, admin) {
  const response = await api('/v1/identity/api-keys', 201, { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: ownerId, name: 'Disposable settings test' } });
  secrets.push(response.plaintext_key);
  return response.plaintext_key;
}
async function signIn(key, userId) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  assert.equal((await readWorkspace(page)).user, userId);
  return page;
}
async function readWorkspace(page) {
  return page.evaluate(async () => {
    const res = await fetch('/v1/cockpit/bootstrap', { cache: 'no-store' });
    const { tenant, principal } = await res.json();
    return { status: res.status, id: tenant?.id, name: tenant?.display_name, user: principal?.id };
  });
}
const sentinel = env.QA_FAILURE_SENTINEL;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const journal = () => readFileSync(output + '/receiver.jsonl','utf8').trim().split('\n').map(JSON.parse);
const runPath = id => '/v1/executions/' + id;
const cockpitRun = id => base + '/cockpit/runs/' + id;
const contains = value => JSON.stringify(value).includes(sentinel);
const exactSafe = 'The connected service rejected the sign-in. Reconnect the connector, then run again. Nothing was changed by this step.';
async function shot(page, name) {
  await page.screenshot({path: output + '/' + name + '.png',
    mask: [page.locator('input[name=api_key], #connector-credential-secret')]});
}
async function complete(id, key) {
  for (let i = 0; i < 60; i++) {
    const detail = await api(runPath(id), 200, {key});
    if (['succeeded', 'failed', 'aborted'].includes(detail.status)) {
      return { detail, steps: (await api(runPath(id) + '/steps', 200, {key})).items };
    }
    await delay(350);
  }
  throw new Error('Execution did not settle');
}
function cli(id, key) {
  return ['get','steps'].map(command => {
    const options = {
      env: { PATH: env.PATH, HOME: env.QA_FAILURE_CLI_HOME, NO_COLOR: '1', NO_UPDATE_CHECK:'1',
        SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: key }, encoding: 'utf8', timeout: 20000,
    };
    const run = spawnSync(env.QA_FAILURE_CLI, ['executions', command, id, '--json'], options);
    const plain = spawnSync(env.QA_FAILURE_CLI, ['executions', command, id], options);
    assert.equal(run.status, 0, 'signed CLI execution ' + command + ' JSON exit status');
    assert.equal(plain.status, 0, 'signed CLI execution ' + command + ' text exit status');
    return { command, status: run.status, payload: JSON.parse(run.stdout), text: plain.stdout };

  });
}
async function activate(page, draft, key) {
  const path = '/v1/workflows/' + draft.workflow_id;
  const review = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200, {key});
  return page.evaluate(async ({ path, payload }) => {
    const { csrf_token } = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'x-subkit-csrf': csrf_token,
    }, body: JSON.stringify(payload) });
    return { status: response.status, code: (await response.json().catch(() => null))?.code };
  }, { path: path + '/activate-draft', payload: { workflow_version_id: draft.version_id,
    expected_current_version_id: null, expected_manifest_digest: review.digest, execution_environment: 'dev' } });
}

try {
  assert.equal((await api('/health', 200)).version, PIN.version);
  const boot = await api('/v1/bootstrap/complete', 200, {method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'run-operator@example.test', tenant_name: oldName,
    llm_provider: 'mock', llm_api_key: 'mock',
  }});
  secrets.push(boot.api_key);
  const key = await keyFor(boot.user_id, boot.api_key);
  const egress = '/v1/settings/egress.mode';
  await api(egress, 200, {key, method: 'PUT', body: {value:'permissive'}});
  for (let i = 0; i < 30; i++) {
    if ((await api(egress, 200, {key})).value === 'permissive') break;
    assert.ok(i < 29);
    await delay(350);
  }
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({executablePath: '/usr/bin/chromium'});
  owner = await signIn(key, boot.user_id);
  results.cases = {};
  for (const mode of ['standard','sensitive']) {
    stage = 'activate and run ' + mode;
    const connector = await api('/v1/connectors', 201, {key, method: 'POST', body: {
      slug: 'inventory-' + mode, name: 'Inventory ' + mode, driver: 'http', auth_type: 'bearer',
      environment: 'dev', base_url: env.QA_FIXTURE_ORIGIN + '/' + mode,
    }});
    await api('/v1/connectors/' + connector.id + '/credentials', 201, {key, method: 'POST',
      body: {mode: 'bearer', token: env.QA_REJECTED_KEY}});
    const draft = await api('/v1/workflows/drafts', 201, {key, method:'POST', body: {definition:{
      name: 'Inventory read ' + mode, slug: 'inventory-read-' + mode,
      ...(mode === 'sensitive' ? {execution_privacy:'sensitive'} : {}),
      steps: [{id:'read', kind:'request', method:'GET', connector_id:connector.id, path:'/records', max_retries:0}],
    }}});
    const activation = await activate(owner, draft, key);
    const row = results.cases[mode] = { connector: connector.id, workflow: draft.workflow_id, version: draft.version_id, activation };
    assert.equal(activation.status, 200);
    const started = await api('/v1/executions', 200, {key, method:'POST', body:{
      source:'saved', workflow_id:draft.workflow_id, input:{}, idempotency_key:'failure-' + mode,
    }});
    row.id = started.execution_id;
    row.initialResponseContainsSentinel = contains(started);
    row.original = await complete(row.id, key);
    row.cli = cli(row.id, key);
    row.history = await api('/v1/executions?workflow_id=' + row.workflow + '&limit=10', 200, {key});
    row.rejected = journal().filter(event => event.mode === mode);
    assert.deepEqual(row.rejected.map(event => [event.status,event.fixture]), [[401,'rejected']]);
    assert.equal(row.original.detail.status, 'failed');
  }

  stage = 'read safe confidential failure through fresh Cockpit with expected action';
  const sensitive = results.cases.sensitive;
  const standard = results.cases.standard;
  const fresh = await signIn(key, boot.user_id);
  for (const [mode, row] of Object.entries(results.cases)) {
    await fresh.goto(cockpitRun(row.id));
    const notice = fresh.getByTestId('run-detail-cause');
    await notice.waitFor();
    row.notice = await notice.innerText();
    const remedy = fresh.getByTestId('run-detail-cause-remedy');
    row.action = await remedy.isVisible() ? await remedy.innerText() : null;
    if (mode === 'standard' && await remedy.isVisible()) {
      await remedy.click();
      await fresh.waitForURL(url => url.pathname.includes('/connectors/'));
      row.remedyRoute = new URL(fresh.url()).pathname;
      await fresh.goto(cockpitRun(row.id));
      await notice.waitFor();
    }
    const technical = fresh.getByTestId('run-detail-technical-toggle');
    if (await technical.isVisible()) await technical.click();
    row.uiContainsSentinel = (await fresh.locator('body').innerText()).includes(sentinel);
    await shot(fresh, mode + '-failure');
  }
  results.comparison = { standardRetainsSentinel: contains([standard.original,standard.cli,standard.history]),
    sensitiveRetainsSentinel: contains([sensitive.original,sensitive.cli,sensitive.history]) || sensitive.uiContainsSentinel,
    safeApi: JSON.stringify(sensitive.original).includes(exactSafe),
    safeCli: JSON.stringify(sensitive.cli).includes(exactSafe) };
  stage = 'follow prescribed action and reconnect controlled service';
  const remedy = fresh.getByTestId('run-detail-cause-remedy');
  results.recovery = { action: sensitive.action };
  if (await remedy.isVisible()) {
    await remedy.click();
    for (let i = 0; i < 40 && fresh.url() === cockpitRun(sensitive.id); i++) await delay(200);
    results.recovery.route = new URL(fresh.url()).pathname;
  }
  const target = '/cockpit/connectors/' + sensitive.connector;
  results.recovery.correctRoute = results.recovery.route === target;
  if (!results.recovery.correctRoute) await fresh.goto(base + target);
  const replace = fresh.getByTestId('connector-credential-replace');
  await replace.click();
  await fresh.locator('#connector-credential-secret').fill(env.QA_ACCEPTED_KEY);
  const [saved] = await Promise.all([fresh.waitForResponse(r => r.request().method() === 'POST'
    && new URL(r.url()).pathname === '/v1/connectors/' + sensitive.connector + '/credentials'),
    fresh.getByTestId('connector-credential-save').click()]);
  assert.equal(saved.status(), 201);
  results.recovery.rotatedHttp = saved.status();
  stage = 'rerun the same confidential workflow';
  await fresh.goto(cockpitRun(sensitive.id));
  const [retry] = await Promise.all([fresh.waitForResponse(r => r.request().method() === 'POST'
    && new URL(r.url()).pathname === runPath(sensitive.id) + '/rerun'),
    fresh.getByTestId('run-rerun-open').click()]);
  results.recovery.rerunHttp = retry.status();
  const observedRetry = await retry.json();
  results.recovery.rerunResponse = observedRetry;
  let rerunValue = observedRetry;
  if (![200, 201, 202].includes(retry.status())) {
    assert.equal(observedRetry.code, 'sensitive_resume_forbidden');
    rerunValue = await api(runPath(sensitive.id) + '/rerun', 200, {key, method:'POST', body:{}});
    results.recovery.recoveryViaOriginalCaller = true;
  }
  const newId = rerunValue.execution_id ?? rerunValue.id;
  assert.ok(newId && newId !== sensitive.id);
  results.recovery.result = await complete(newId, key);
  results.recovery.originalAfter = await complete(sensitive.id, key);
  results.recovery.receiver = journal();
  assert.equal(results.recovery.result.detail.status,'succeeded');
  assert.equal(results.recovery.result.detail.workflow_id,sensitive.workflow);
  assert.equal(results.recovery.originalAfter.detail.status,'failed');
  assert.deepEqual(results.recovery.receiver.map(event=>[event.mode,event.status]),
    [['standard',401],['sensitive',401],['sensitive',200]]);
  assert.equal(contains(results.recovery.originalAfter),false);
  assert.equal(results.comparison.standardRetainsSentinel,true,'standard diagnostic control');
  assert.equal(results.comparison.sensitiveRetainsSentinel,false,'confidential exclusion');
  assert.equal(results.comparison.safeApi,true,'public API fixed cause');
  assert.equal(sensitive.cli[0].payload.outcome.cause_class, 'auth_failed');
  assert.equal(standard.remedyRoute, '/cockpit/connectors/' + standard.connector);
  await fresh.goto(cockpitRun(newId));
  await fresh.getByTestId('run-detail-done').waitFor();
  await shot(fresh, 'recovered-sensitive');
  results.status = results.recovery.correctRoute && results.comparison.safeCli ? 'passed' : 'product_discrepancies';
  if (results.status !== 'passed') process.exitCode = 1;
} catch (error) {
  Object.assign(results, {status:'needs_triage',stage,error:String(error.message).slice(0,1500)});
  if (owner) await shot(owner, 'triage').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  let safe = JSON.stringify(results,null,2);
  for (const secret of secrets) if (secret) safe = safe.replaceAll(secret,'[redacted]');
  writeFileSync(output + '/observations.json', safe + '\n');
}
