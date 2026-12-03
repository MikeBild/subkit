import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const report = {
  release: env.QA_RELEASE_TAG, engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA, machine_sha256: env.QA_FIRST_MACHINE_SHA,
  http: [], cases: [],
};
let key;
const get = async path => {
  const response = await call(path);
  report.http.push({ method: 'GET', path, status: response.status });
  return ensure(response, 200, path);
};
async function call(path, { method = 'GET', body, state, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(state ? { 'x-subkit-csrf': state.csrf } : credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  if (state) return state.page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options });
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
async function signIn(browser) {
  const page = browser.pages()[0] ?? await browser.newPage();
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = page.getByTestId('setup-skip');
  const navigation = page.getByTestId('nav-settings');
  await skip.or(navigation).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await navigation.waitFor();
  const bootstrap = ensure(await call('/v1/cockpit/bootstrap', { state: { page } }), 200, 'Cockpit bootstrap');
  return { page, csrf: bootstrap.csrf_token };
}
async function makeWorkflow(name, slug, state) {
  const definition = {
    name, slug, input_schema: { type: 'object', required: ['marker'], properties: {
      marker: { type: 'string' }, fail: { type: 'boolean' },
    } },
    steps: [
      { kind: 'transform', id: 'known-output', language: 'javascript',
        expression: 'return { result_markdown: "## Subscription fixture result\\n" + input.input.marker, marker: input.input.marker };' },
      { kind: 'transform', id: 'controlled-failure', language: 'javascript',
        expression: 'if (input.input.fail) throw new Error("SUBSCRIPTION_FIXTURE_FAILURE"); return input.scope["known-output"].data;' },
    ],
  };
  const draft = ensure(await call('/v1/workflows/drafts', { method: 'POST', body: { definition } }), 201, 'save inert draft');
  const path = '/v1/workflows/' + draft.workflow_id;
  const preview = await get(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  assert.equal(preview.eligible_for_repeated_runs, true);
  const authority = ensure(await call(path + '/execution-authorities', { state, method: 'POST', body: {
    workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from,
    valid_until: preview.suggested_bounds.valid_until, max_runs: 10, activation: { expected_current_version_id: null },
  } }), 201, 'approve the local fixture');
  return { id: draft.workflow_id, version: draft.version_id, authority: authority.id, name, slug };
}

async function detail(id) {
  const path = '/v1/executions/' + id;
  for (let attempt = 0; attempt < 30; attempt++) {
    const run = await get(path);
    if (['succeeded', 'failed', 'aborted', 'timed_out'].includes(run.status)) return run;
    await pause(300);
  }
  throw new Error('Execution was not terminal ' + id);
}
async function run(fixture, marker, fail) {
  const receipt = ensure(await call('/v1/executions', { method: 'POST', body: {
    source: 'saved', workflow_id: fixture.id, input: { marker, fail },
    execution_authority_id: fixture.authority,
  } }), 200, 'start the approved workflow');
  const row = await detail(receipt.execution_id);
  assert.equal(row.status, fail ? 'failed' : 'succeeded', JSON.stringify(row.error));
  assert.equal(row.workflow_version_id, fixture.version);
  assert.equal(row.execution_authority_id, fixture.authority);
  return { id: receipt.execution_id, status: row.status, version: row.workflow_version_id,
    source: row.request_source, started_at: row.started_at, marker };
}


const base = env.QA_BASE;
const out = env.QA_FIRST_OUTPUT;
const wide = { width: 1440, height: 900 };
const shot = (page, name) => page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });

async function support(page, goal) {
  const filename = 'Support fixture.txt';
  const content = 'Synthetic document retained during list interruption.';
  const created = await call('/v1/files/inline', { method: 'POST', body: {
    filename, content_type: 'text/plain', content_base64: Buffer.from(content).toString('base64'),
  } });
  assert.ok([200, 201].includes(created.status), 'fixture file write HTTP ' + created.status);
  const id = created.data.id;
  goal.savedBefore = await get('/v1/files/' + id);
  const trace = randomUUID().replaceAll('-', '');
  const code = 'service_unavailable';
  const route = url => url.pathname === '/v1/files';
  let recover = false;
  goal.responses = [];
  page.on('response', async response => {
    if (new URL(response.url()).pathname !== '/v1/files') return;
    const row = { status: response.status(), trace: response.headers()['x-trace-id'],
      responseDate: response.headers().date, receivedAt: new Date().toISOString() };
    goal.responses.push(row);
    if (row.status === 503) row.body = await response.json().catch(() => null);
  });
  await page.route(route, async intercepted => {
    if (recover || intercepted.request().method() !== 'GET') return intercepted.continue();
    await intercepted.fulfill({ status: 503, contentType: 'application/json',
      headers: { 'x-trace-id': trace, date: new Date().toUTCString() }, json: { code, message: 'Synthetic list interruption' } });
  });
  const before = Date.now();
  try {
    await page.goto(base + '/cockpit/files');
    const toggle = page.getByRole('button', { name: /^Technical details?$/i });
    await toggle.waitFor({ timeout: 20000 });
    goal.initiallyCollapsed = (await toggle.getAttribute('aria-expanded')) === 'false';
    await toggle.click();
    const technical = page.locator('[data-testid$="-technical"]').filter({ hasText: trace }).first();
    await technical.waitFor();
    goal.rows = await technical.locator('dt').evaluateAll(nodes =>
      Object.fromEntries(nodes.map(node => [node.textContent, node.nextElementSibling.textContent])));
    await page.getByRole('button', { name: /^Copy(?: details)?$/i }).click();
    await page.waitForFunction(async traceId => (await navigator.clipboard.readText()).includes(traceId), trace,
      { timeout: 2500 }).catch(() => {});
    goal.clipboard = await page.evaluate(() => navigator.clipboard.readText());
    goal.capturedAt = new Date().toISOString();
    await shot(page, 'support-technical-details');
    recover = true;
    await page.getByRole('button', { name: /try again/i }).first().click();
    await page.getByText(filename, { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText(filename, { exact: true }).first().waitFor();
    goal.savedAfter = await get('/v1/files/' + id);
    const read = await fetch(base + '/v1/files/' + id + '/content', { headers: { authorization: 'Bearer ' + key } });
    goal.savedContent = await read.text();
    goal.contentStatus = read.status;
    await shot(page, 'support-recovered-list');
    assert.equal(goal.initiallyCollapsed, true);
    assert.ok(goal.responses.some(row => row.status === 503 && row.trace === trace && row.body?.code === code));
    assert.ok(goal.responses.some(row => row.status === 200));
    assert.ok(Object.values(goal.rows).includes(trace));
    assert.ok(Object.values(goal.rows).includes('503'));
    assert.ok(Object.values(goal.rows).includes(code));
    const time = Object.values(goal.rows).find(value => /^\d{4}-\d{2}-\d{2}T/.test(value));
    assert.ok(Date.parse(time) >= before && Date.parse(time) <= Date.parse(goal.capturedAt), 'UI time within observed failure window');
    for (const value of [trace, '503', code, time]) assert.ok(goal.clipboard.includes(value), 'missing copied field ' + value);
    assert.equal(goal.savedBefore.id, goal.savedAfter.id);
    assert.equal(goal.contentStatus, 200);
    assert.equal(goal.savedContent, content);
  } catch (error) {
    goal.failurePath = new URL(page.url()).pathname;
    goal.visible = (await page.locator('body').innerText()).slice(-1800);
    await shot(page, 'support-diagnostic');
    throw error;
  } finally {
    await page.unroute(route);
  }
}

async function investigation(openProfile, profile, fixture, goal) {
  let context = await openProfile(profile);
  const url = base + '/cockpit/workflows/' + fixture.id;
  let page;
  try {
    page = (await signIn(context)).page;
    await page.goto(url);
    const panel = () => page.getByTestId('side-panel');
    const tab = name => page.getByTestId('side-panel-tab-' + name);
    if (!(await panel().isVisible())) await page.getByTestId('side-panel-toggle').filter({ visible: true }).first().click();
    await tab('details').click();
    const slug = () => page.getByTestId('workflow-technical-slug').getByText(fixture.slug, { exact: true });
    await slug().waitFor();
    const resizer = page.getByTestId('side-panel-resize');
    const initial = Number(await resizer.getAttribute('aria-valuenow'));
    const initialPixels = (await panel().boundingBox()).width;
    await resizer.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const adjusted = Number(await resizer.getAttribute('aria-valuenow'));
    const adjustedPixels = (await panel().boundingBox()).width;
    assert.notEqual(adjusted, initial);
    assert.notEqual(adjustedPixels, initialPixels);
    await tab('history').click();
    const history = page.getByTestId('side-panel-history');
    await history.waitFor();
    const auditPath = '/v1/audit-log?resource_type=workflow&resource_id=' + fixture.id + '&limit=30';
    const audit = (await get(auditPath)).items;
    assert.ok(audit.length > 0 && audit.every(row => row.resource_id === fixture.id));
    goal.before = { path: new URL(page.url()).pathname, initial, adjusted, initialPixels, adjustedPixels, tab: await panel().getAttribute('data-side-panel-tab'),
      history: await history.innerText(), auditIds: audit.map(row => row.id), workflow: await get('/v1/workflows/' + fixture.id) };
    await shot(page, 'panel-before-browser-close');
    await context.close();
    context = await openProfile(profile);
    page = context.pages()[0] ?? await context.newPage();
    await page.goto(url);
    await page.getByTestId('side-panel').waitFor();
    await page.getByTestId('side-panel-history').waitFor();
    goal.reopened = { path: new URL(page.url()).pathname, open: await panel().isVisible(),
      tab: await panel().getAttribute('data-side-panel-tab'), width: Number(await page.getByTestId('side-panel-resize').getAttribute('aria-valuenow')),
      history: await page.getByTestId('side-panel-history').innerText(), pixels: (await panel().boundingBox()).width };
    await shot(page, 'panel-reopened-same-profile');
    await tab('details').click();
    await slug().waitFor();
    goal.reopened.slug = fixture.slug;
    await page.setViewportSize({ width: 650, height: 820 });
    const overlay = page.getByTestId('side-panel-sheet');
    await page.getByTestId('side-panel-resize').waitFor({ state: 'hidden' });
    if (!(await overlay.isVisible())) await page.getByTestId('side-panel-toggle').filter({ visible: true }).first().click();
    await overlay.waitFor();
    await slug().waitFor();
    goal.overlay = { path: new URL(page.url()).pathname, open: await overlay.isVisible(), tab: await panel().getAttribute('data-side-panel-tab') };
    await shot(page, 'panel-narrow-overlay');
    await overlay.getByTestId('side-panel-close').click();
    await overlay.waitFor({ state: 'hidden' });
    goal.afterOverlay = { path: new URL(page.url()).pathname, open: await panel().isVisible() };
    await shot(page, 'panel-narrow-return');
    assert.equal(goal.reopened.path, goal.before.path);
    assert.equal(goal.reopened.tab, 'history');
    assert.equal(goal.reopened.width, adjusted);
    assert.equal(goal.reopened.pixels, adjustedPixels);
    assert.equal(goal.reopened.open, true);
    assert.equal(goal.reopened.history, goal.before.history);
    assert.equal(goal.afterOverlay.path, goal.before.path);
    assert.equal(goal.afterOverlay.open, false);
    const comparison = await openProfile('comparison-profile');
    try {
      const otherPage = (await signIn(comparison)).page;
      await otherPage.goto(url);
      await otherPage.getByRole('heading', { name: fixture.name, exact: true }).first().waitFor();
      goal.comparison = { path: new URL(otherPage.url()).pathname, open: await otherPage.getByTestId('side-panel').isVisible() };
    } catch (error) {
      goal.comparison = { observation: String(error.message).split('\n')[0] };
    } finally {
      await comparison.close();
    }
  } catch (error) {
    if (page && !page.isClosed()) {
      goal.failurePath = new URL(page.url()).pathname;
      goal.visible = (await page.locator('body').innerText()).slice(-1800);
      await shot(page, 'panel-diagnostic');
    }
    throw error;
  } finally {
    await context.close();
  }
}

async function check(id, work) {
  const goal = { id, status: 'unverified' };
  report.cases.push(goal);
  try {
    await work(goal);
    goal.status = 'passed';
  } catch (error) {
    goal.error = String(error.message).split('\n').slice(0, 8).join('\n');
    process.exitCode = 1;
  }
}
try {
  assert.equal((await get('/health')).version, PIN.version);
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'support-analyst@example.test',
    tenant_name: 'Synthetic Cockpit support', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic Cockpit support',
  } }), 201, 'analyst key').plaintext_key;
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const openProfile = profile => chromium.launchPersistentContext(profile, {
    executablePath: '/usr/bin/chromium', viewport: wide, locale: 'en-US', timezoneId: 'UTC',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const setup = await openProfile('support-profile');
  let fixture;
  try {
    const state = await signIn(setup);
    await check('operator-copy-correlated-error-and-retry-list', goal => support(state.page, goal));
    fixture = await makeWorkflow('Dispatch investigation', 'dispatch-investigation', state);
    report.execution = await run(fixture, 'persisted-investigation-control', false);
  } finally { await setup.close(); }
  await check('analyst-resume-side-panel-investigation-in-same-browser', goal =>
    investigation(openProfile, 'investigation-profile', fixture, goal));
} catch (error) {
  report.error = String(error.message).slice(0, 1500);
  process.exitCode = 1;
} finally {
  writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ error: report.error, cases: report.cases.map(({ id, status, error }) => ({ id, status, error })) }));
}
