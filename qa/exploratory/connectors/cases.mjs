import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
import { subjectEngineVersion } from '../subject-version.mjs';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');

const e = process.env;
const results = e.QA_RESULTS;
const A = 'http://receiver-a:8081';
const B = 'http://receiver-b:8081';
const TLS_A = 'https://receiver-a.qa.test:8081';
const TLS_B = 'https://receiver-b.qa.test:8081';
const initialName = 'Shard Connector';
const renamed = 'Shard Connector CLI';
const edited = 'Shard Connector Cockpit';
const started = performance.now();
const report = {
  release: process.env.QA_RELEASE_TAG ?? PIN.tag,
  version: subjectEngineVersion(process.env, PIN.tag),
  started_utc: new Date().toISOString(),
  image: e.SUBKIT_IMAGE,
  running_image_config: e.QA_ENGINE_ID,
  running_engine_binary_sha256: e.QA_ENGINE_BINARY_SHA,
  cli_binary_sha256: e.QA_CLI_SHA,
  machine_sha256: e.QA_MACHINE_SHA,
  persona: 'Synthetic self-hosted workspace administrator, acting as connector operator in DEV',
  observations: [],
};
function persist() {
  writeFileSync(results + '/observations.json', JSON.stringify(report, null, 2) + '\n');
}
async function http(url, options = {}) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), ...options });
  return { status: response.status, body: await response.json() };
}
async function counts() {
  const receipts = await Promise.all([e.QA_RECEIVER_A, e.QA_RECEIVER_B].map(url => http(url)));
  return receipts.map(({ status, body }, index) => {
    assert.equal(status, 200);
    assert.equal(body.receiver, ['A', 'B'][index]);
    assert.equal(body.count, body.events.length);
    return body;
  });
}
async function step(label, expectedEvents, action) {
  const before = await counts();
  const row = { label, before: before.map(x => x.count), status: 'running' };
  report.observations.push(row);
  try {
    row.outcome = await action();
    row.status = 'observed';
  } catch (error) {
    row.status = 'failed';
    throw error;
  } finally {
    const after = await counts();
    row.after = after.map(x => x.count);
    row.events = after.map((x, i) => x.events.slice(before[i].count));
    persist();
  }
  assert.deepEqual(row.events, expectedEvents, label);
  row.status = row.outcome?.verdict ?? 'passed';
  persist();
}
const probeConfig = path => ({ probe_endpoint: { method: 'GET', path, expected_status: [200, 299] } });
const fixture = e.QA_RUNTIME + '/definition.json';
function define(body) {
  writeFileSync(fixture, JSON.stringify(body));
  return fixture;
}
async function main() {
  const readiness = await http(e.QA_BASE + '/ready');
  assert.equal(readiness.status, 200);
  const health = await http(e.QA_BASE + '/health');
  assert.equal(health.body.version, report.version);
  report.running_health_version = health.body.version;
  const jsonHeader = { 'Content-Type': 'application/json' };
  const bootstrap = await http(e.QA_BASE + '/v1/bootstrap/complete', {
    method: 'POST', headers: jsonHeader, body: JSON.stringify({
      token: e.SUBKIT_BOOTSTRAP_KEY, admin_email: 'operator@subkit-qa.example',
      tenant_name: 'Connector QA', llm_provider: 'mock', llm_api_key: 'mock',
    }),
  });
  assert.equal(bootstrap.status, 200, 'bootstrap synthetic workspace');
  const issued = await http(e.QA_BASE + '/v1/identity/api-keys', {
    method: 'POST', headers: { ...jsonHeader, Authorization: 'Bearer ' + bootstrap.body.api_key },
    body: JSON.stringify({ owner_kind: 'user', owner_id: bootstrap.body.user_id, name: 'Connector QA operator' }),
  });
  assert.equal(issued.status, 201);
  const key = issued.body.plaintext_key;
  const headers = { Authorization: 'Bearer ' + key };
  let id;
  function command(group, args, expected = 0) {
    const result = spawnSync(e.QA_RUNTIME + '/subkit', [group, ...args, '--json'], {
      encoding: 'utf8', timeout: 30_000,
      env: { PATH: e.PATH, HOME: e.QA_RUNTIME + '/home', SUBKIT_ENGINE_URL: e.QA_BASE,
        SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1', NO_COLOR: '1', SUBKIT_DEBUG: '1',
        SUBKIT_DEBUG_FILE: e.QA_RUNTIME + '/cli-debug.raw' },
    });
    if (result.status !== expected) {
      const diagnostic = result.stderr.trim().replace(/wf_live_[\w-]+/g, '[redacted]').slice(-300);
      assert.equal(result.status, expected, 'CLI exit for ' + group + ' ' + args[0] + ' ' + diagnostic);
    }
    try {
      return { code: result.status, response: JSON.parse(result.stdout) };
    } catch {
      throw new Error('CLI did not return JSON for ' + args[0]);
    }
  }
  const cli = (args, expected) => command('connectors', args, expected);
  report.egress = 'released production Compose defaults';
  async function state(expectedName, expectedBase, expectedPath) {
    const { status, body } = await http(e.QA_BASE + '/v1/connectors/' + id, { headers });
    assert.equal(status, 200);
    assert.equal(body.display_name, expectedName);
    assert.equal(body.base_url, expectedBase);
    assert.equal(body.config.probe_endpoint.path, expectedPath);
    assert.equal(body.environment, 'dev');
    return { name: body.display_name, endpoint: body.base_url, probe_path: body.config.probe_endpoint.path, environment: body.environment };
  }
  const createDefinition = { name: initialName, slug: 'shard-connector', driver: 'http',
    base_url: A, auth_type: 'none', environment: 'dev', config: probeConfig('/check') };
  await step('cli-checked-create-private-destination-denied', [[], []], async () => {
    const result = spawnSync(e.QA_RUNTIME + '/subkit',
      ['connectors', 'create', '--file', define(createDefinition), '--json'], {
        encoding: 'utf8', timeout: 30_000,
        env: { PATH: e.PATH, HOME: e.QA_RUNTIME + '/home', SUBKIT_ENGINE_URL: e.QA_BASE, SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1' },
      });
    assert.equal(result.status, 64);
    const list = await http(e.QA_BASE + '/v1/connectors', { headers });
    assert.equal(list.status, 200);
    assert.equal(list.body.items.some(item => item.slug === createDefinition.slug), false);
    return { verdict: 'delivery-blocked', exit: result.status, persisted: false };
  });
  await step('cli-create-metadata-without-probe', [[], []], async () => {
    const create = cli(['create', '--file', define(createDefinition), '--skip-checks']);
    id = create.response.id;
    assert.match(id, /^[0-9a-f-]{36}$/i);
    return state(initialName, A, '/check');
  });
  await step('cli-rename', [[], []], async () => {
    cli(['patch', id, '--name', renamed]);
    return state(renamed, A, '/check');
  });
  await step('cli-change-private-endpoint-to-b', [[], []], async () => {
    cli(['patch', id, '--file', define({ base_url: B, config: probeConfig('/fail') })]);
    return state(renamed, B, '/fail');
  });
  await step('cli-test-private-b-denied', [[], []], async () => {
    const probe = cli(['test', id], 1);
    assert.equal(probe.response.ok, false);
    assert.match(probe.response.detail, /private_ip_(resolved|blocked)/);
    return { verdict: 'delivery-blocked', exit: probe.code, ok: false, detail: probe.response.detail };
  });
  await step('cli-correct-probe-path', [[], []], async () => {
    cli(['patch', id, '--file', define({ config: probeConfig('/check') })]);
    return state(renamed, B, '/check');
  });
  const browser = await chromium.launch({ executablePath: e.QA_CHROMIUM_EXECUTABLE });
  report.chromium = browser.version();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await page.goto(e.QA_BASE, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('auth-provider-api-key').click();
    const keyInput = page.locator('input[name=api_key]');
    await keyInput.fill(key);
    await Promise.all([
      page.waitForURL(/\/cockpit(?:[/?#]|$)/),
      keyInput.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
    ]);
    await page.goto(e.QA_BASE + '/cockpit/connectors');
    const skip = page.getByTestId('setup-skip');
    const connector = page.getByText(renamed, { exact: true }).filter({ visible: true }).first();
    await skip.or(connector).first().waitFor();
    if (await skip.isVisible()) {
      await skip.click();
      await skip.waitFor({ state: 'hidden' });
      await page.goto(e.QA_BASE + '/cockpit/connectors');
    }
    await connector.click();
    const test = page.getByTestId('connector-test');
    await test.waitFor();
    await step('cockpit-retry-private-b-denied', [[], []], async () => {
      const [res] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' &&
          new URL(r.url()).pathname === '/v1/connectors/' + id + '/test'),
        test.click(),
      ]);
      assert.equal(res.status(), 200);
      const probe = await res.json();
      assert.equal(probe.ok, false);
      assert.match(probe.detail, /private_ip_(resolved|blocked)/);
      await page.getByTestId('connector-probe-result').waitFor();
      await page.screenshot({ path: results + '/cockpit-delivery-denied.png', animations: 'disabled' });
      return { verdict: 'delivery-blocked', http: res.status(), ok: false, detail: probe.detail };
    });
    async function editDialog() {
      await page.getByTestId('connector-menu').click();
      await page.getByTestId('connector-menu-edit').click();
      return page.getByTestId('connector-edit-dialog');
    }
    await step('cockpit-http-rename-regression', [[], []], async () => {
      const dialog = await editDialog();
      const address = dialog.locator('#connector-edit-address');
      assert.equal(await address.inputValue(), B);
      await dialog.locator('#connector-edit-name').fill(edited);
      const writeRequests = [];
      const observe = request => {
        if (request.method() === 'PATCH' && new URL(request.url()).pathname === '/v1/connectors/' + id) {
          writeRequests.push(request.method());
        }
      };
      page.on('request', observe);
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      const validation = dialog.getByText('Enter an address with https://.', { exact: true });
      await validation.waitFor({ timeout: 5000 });
      const text = await validation.innerText();
      assert.match(text, /https/i);
      assert.equal(writeRequests.length, 0);
      page.off('request', observe);
      await page.screenshot({ path: results + '/cockpit-http-rename-blocked.png', animations: 'disabled' });
      const saved = await state(renamed, B, '/check');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      return { verdict: 'confirmed-defect', validation: text, patch_requests: writeRequests.length, saved };
    });
    await step('cli-save-https-b-address', [[], []], async () => {
      cli(['patch', id, '--file', define({ base_url: TLS_B })]);
      return state(renamed, TLS_B, '/check');
    });
    await page.reload();
    await test.waitFor();
    await step('cockpit-rename-and-change-endpoint-back-to-a', [[], []], async () => {
      const dialog = await editDialog();
      assert.equal(await dialog.locator('#connector-edit-address').inputValue(), TLS_B);
      await dialog.locator('#connector-edit-name').fill(edited);
      await dialog.locator('#connector-edit-address').fill(TLS_A);
      await page.screenshot({ path: results + '/cockpit-edit.png', animations: 'disabled' });
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      return state(edited, TLS_A, '/check');
    });
    await page.reload();
    await page.getByText(edited, { exact: true }).filter({ visible: true }).first().waitFor();
    await step('cockpit-reopen-and-cancel', [[], []], async () => {
      const dialog = await editDialog();
      assert.equal(await dialog.locator('#connector-edit-address').inputValue(), TLS_A);
      assert.equal(await dialog.locator('#connector-edit-name').inputValue(), edited);
      await dialog.locator('#connector-edit-address').fill(TLS_B);
      await dialog.locator('#connector-edit-name').fill('Cancelled synthetic name');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      return state(edited, TLS_A, '/check');
    });
    await step('cockpit-validate-invalid-address', [[], []], async () => {
      const dialog = await editDialog();
      await dialog.locator('#connector-edit-address').fill('http://receiver-b.qa.test:8081');
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.getByText('Enter an address with https://.', { exact: true }).waitFor();
      await page.screenshot({ path: results + '/cockpit-address-validation.png', animations: 'disabled' });
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      return state(edited, TLS_A, '/check');
    });
    await step('cockpit-rollback-and-reopen', [[], []], async () => {
      const dialog = await editDialog();
      await dialog.locator('#connector-edit-address').fill(TLS_B);
      await dialog.locator('#connector-edit-name').fill(renamed);
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      const saved = await state(renamed, TLS_B, '/check');
      await page.reload();
      const reopened = await editDialog();
      assert.equal(await reopened.locator('#connector-edit-address').inputValue(), TLS_B);
      assert.equal(await reopened.locator('#connector-edit-name').inputValue(), renamed);
      await page.screenshot({ path: results + '/cockpit-rollback-reopened.png', animations: 'disabled' });
      return saved;
    });
  } finally {
    await browser.close();
  }
  report.final_receivers = await counts();
}
try {
  await main();
} catch (error) {
  report.failure = { type: error.name, message: String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]') };
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  const usage = process.resourceUsage();
  report.process = { elapsed_seconds: (performance.now() - started) / 1000,
    user_cpu_seconds: usage.userCPUTime / 1e6, system_cpu_seconds: usage.systemCPUTime / 1e6,
    max_rss_kib: usage.maxRSS };
  persist();
}
