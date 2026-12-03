import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const priceRoute = '/v1/settings/tokens.prices';
const statsRoute = '/v1/stats/llm';
const modelA = 'qa-overlap-alfa';
const modelB = 'qa-overlap-beta';
const observed = {};
const receipts = [];
const started = new Date().toISOString();
const expected = 'After both workspace price saves succeed, model Alfa retains the first rate and model Beta retains the second. Both costs are recalculated.';
const result = { id: 'usage-preserve-disjoint-model-prices-from-overlapping-cockpit-edits', expected,
  contract: 'apps/engine/src/http/reference/usage-and-costs.en.md:138-148', started,
  release: process.env.QA_RELEASE_TAG, engine_sha256: process.env.QA_SIGNED_ENGINE_SHA, observed, receipts };
let browser;
let readyForAssertion = false;

function receipt(surface, method, path, status, trace) {
  const row = { surface, method, path: path.split('?')[0], status, trace_id: trace };
  receipts.push(row);
  return row;
}

async function api(path, { key, method = 'GET', body, status = 200 } = {}) {
  const res = await fetch(base + path, { method,
    headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  receipt('HTTP', method, path, res.status, res.headers.get('x-trace-id'));
  assert.equal(res.status, status, method + ' ' + path.split('?')[0]);
  return res.json();
}

function visible(page, id) {
  return page.getByTestId(id).filter({ visible: true }).first();
}

async function edit(page, model) {
  await visible(page, 'nav-usage').click();
  await visible(page, 'usage-tab-breakdown').click();
  await visible(page, 'usage-window-24h').click();
  await visible(page, 'usage-grouping').getByText('Model', { exact: true }).click();
  await visible(page, 'usage-breakdown').getByText(model, { exact: true }).filter({ visible: true }).click();
  await visible(page, 'usage-price-open').click();
  await visible(page, 'usage-price-dialog').waitFor();
}

async function login(key) {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC',
    viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await visible(page, 'auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await input.fill(key);
  await input.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = visible(page, 'setup-skip');
  await visible(page, 'nav-usage').or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  return page;
}

async function save(page, name) {
  const [res] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === priceRoute &&
      response.request().method() === 'PUT'),
    visible(page, 'usage-price-save').click(),
  ]);
  receipt('Cockpit', 'PUT', priceRoute, res.status(), (await res.allHeaders())['x-trace-id']);
  observed[name] = { status: res.status(), request: res.request().postDataJSON() };
  assert.equal(res.status(), 200);
  await page.getByText('Price saved', { exact: true }).first().waitFor();
  await visible(page, 'usage-price-dialog').waitFor({ state: 'hidden' });
}

async function screenshot(page, name) {
  await page.screenshot({ path: 'evidence/' + name + '.png',
    mask: [page.locator('input,textarea,[contenteditable=true]'), page.getByText(/@example.test/)] });
}

function engineEvidence() {
  const rows = readFileSync('engine.private.log', 'utf8').split('\n').flatMap(line => {
    let event;
    try { event = JSON.parse(line); } catch { return []; }
    if (event.module !== 'http' || event.ts < started || !/^[a-f0-9]{32}$/.test(event.trace_id ?? '') ||
        !['request.started', 'request.completed'].includes(event.action) ||
        !['GET', 'PUT', 'POST'].includes(event.method) || !event.path?.startsWith('/v1/')) return [];
    return [{ ts: event.ts, action: event.action, method: event.method, path: event.path,
      status: event.status, trace_id: event.trace_id, execution_id: event.execution_id ?? null }];
  });
  writeFileSync('evidence/engine-requests.jsonl', rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  for (const row of receipts) {
    const entries = rows.filter(event => event.trace_id === row.trace_id && event.method === row.method && event.path === row.path);
    assert.deepEqual(entries.map(item => item.action), ['request.started', 'request.completed'], row.method + ' ' + row.path);
    assert.equal(entries[1].status, row.status);
    assert.ok(entries[0].ts <= entries[1].ts);
  }
  const priceWrites = rows.filter(row => row.action === 'request.completed' && row.method === 'PUT' && row.path === priceRoute);
  assert.equal(priceWrites.length, 2);
  assert.deepEqual(priceWrites.map(row => row.trace_id), receipts.filter(row => row.surface === 'Cockpit').map(row => row.trace_id));
}

try {
  const boot = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'pricing-first@example.test',
    tenant_name: 'Synthetic Price Editing QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const user = await api('/v1/identity/users', { key: boot.api_key, method: 'POST', status: 201, body: {
    email: 'pricing-second@example.test', display_name: 'Second price editor', role: 'admin', invite: {},
  } });
  await api('/v1/identity/invites/redeem', { method: 'POST', body: { token: user.invite.plaintext_token } });
  const keyFor = async id => (await api('/v1/identity/api-keys', { key: boot.api_key, method: 'POST', status: 201,
    body: { owner_kind: 'user', owner_id: id, name: 'Synthetic Cockpit price editor',
      expires_at: new Date(Date.now() + 3600000).toISOString() } })).plaintext_key;
  const firstKey = await keyFor(boot.user_id);
  const secondKey = await keyFor(user.id);
  assert.notEqual(boot.user_id, user.id);
  const tenant = boot.tenant_id;
  assert.match(tenant, /^[a-f0-9-]{36}$/);
  const at = new Date(Date.now() - 60000);
  const month = Number(at.toISOString().slice(0, 7).replace('-', ''));
  const sql = "INSERT INTO llm_usage (tenant_id,flow,model,prompt_tokens,completion_tokens,total_tokens,result,created_at,month_bucket) VALUES " +
    [modelA, modelB].map(model => "('" + tenant + "','conversation','" + model +
      "',100000,100000,200000,'success','" + at.toISOString() + "'," + month + ')').join(',') + ';';
  execFileSync('docker', ['exec', '-i', process.env.QA_COMPOSE_PROJECT + '-postgres-1', 'psql',
    '-U', 'subkit', '-d', 'subkit', '-At', '-v', 'ON_ERROR_STOP=1'], { input: sql });
  const from = new Date(at.getTime() - 3600000).toISOString();
  const query = new URLSearchParams({ bucket: 'hour', from, to: new Date().toISOString(), group_by: 'model' });
  const readRates = async () => (await api(priceRoute + '?tenant=' + tenant, { key: boot.api_key })).value;
  const readCosts = async () => (await api(statsRoute + '?' + query, { key: boot.api_key })).cost;
  const onlyFixtureRates = rates => rates.filter(row => [modelA, modelB].includes(row.model))
    .map(({ model, input_per_mtok, output_per_mtok }) => ({ model, input_per_mtok, output_per_mtok }))
    .sort((left, right) => left.model.localeCompare(right.model));
  observed.baseline = await readCosts();
  assert.deepEqual([...observed.baseline.unpriced_models].sort(), [modelA, modelB]);
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
  const first = await login(firstKey);
  const second = await login(secondKey);
  await edit(first, modelA);
  await edit(second, modelB);
  await first.locator('#usage-price-input').fill('10');
  await first.locator('#usage-price-output').fill('20');
  await second.locator('#usage-price-input').fill('30');
  await second.locator('#usage-price-output').fill('40');
  await save(first, 'first_save');
  observed.after_first = onlyFixtureRates(await readRates());
  const alfa = { model: modelA, input_per_mtok: 10, output_per_mtok: 20 };
  const beta = { model: modelB, input_per_mtok: 30, output_per_mtok: 40 };
  assert.deepEqual(observed.after_first, [alfa]);
  await save(second, 'second_save');
  observed.after_second = onlyFixtureRates(await readRates());
  observed.final_cost = await readCosts();
  await first.reload({ waitUntil: 'domcontentloaded' });
  await visible(first, 'usage-kpi-cost').waitFor();
  observed.reopened_cost = await visible(first, 'usage-kpi-cost').innerText();
  await screenshot(first, 'usage-after-overlapping-saves');
  await screenshot(second, 'usage-second-editor-after-save');
  engineEvidence();
  readyForAssertion = true;
  assert.deepEqual(observed.after_second, [alfa, beta]);
  assert.equal(observed.final_cost.amount, 10);
  assert.equal(observed.final_cost.unpriced_calls, 0);
  result.status = 'passed';
} catch (error) {
  result.status = readyForAssertion ? 'failed' : 'inconclusive';
  result.assertion = String(error.message).replaceAll(base, '<loopback>');
  if (!readyForAssertion) {
    try { engineEvidence(); } catch (evidenceError) { result.evidence_error = evidenceError.message; }
  }
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  result.ended = new Date().toISOString();
  writeFileSync('evidence/result.json', JSON.stringify(result, null, 2) + '\n');
}
