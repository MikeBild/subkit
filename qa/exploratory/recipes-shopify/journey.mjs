import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { errorText, explainUnreached, installRecipe, verdictFor } from '../recipes-monday/recipe-harness.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_RUNTIME: runtime, QA_HISTORY_OUTPUT: evidence, QA_SHOPIFY_SOURCE: source } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const released = JSON.parse(readFileSync(source, 'utf8')).find(row => row.slug === 'shopify');
const report = { release: process.env.QA_RELEASE_TAG, started: new Date().toISOString(), cases: [
  ['shopify-identify-correct-store', 'Two near-name stores return their own identity and use their own credential.'],
  ['shopify-fulfillment-select-open-orders', 'Only #N-021 and #N-024 are actionable; exclude the similarly named closed order and the canceled order.'],
  ['shopify-reconcile-product-variant-identities', 'The output keeps product, variant and SKU identities for similarly named products.'],
].map(([id, expected]) => ({ id, expected, status: 'pending' })) };
const credentials = { 'north-trading': randomUUID(), 'north-traders': randomUUID() };
const shops = {
  'north-trading': { id: 6101, name: 'North Trading', myshopify_domain: 'north-trading.myshopify.com' },
  'north-traders': { id: 6102, name: 'North Traders', myshopify_domain: 'north-traders.myshopify.com' },
};
const orders = [
  { id: 9021, name: '#N-021', closed_at: null, cancelled_at: null, fulfillment_status: null },
  { id: 9022, name: '#N-021A', closed_at: '2026-10-01T15:00:00Z', cancelled_at: null, fulfillment_status: 'fulfilled' },
  { id: 9023, name: '#N-023', closed_at: null, cancelled_at: '2026-10-01T16:00:00Z', fulfillment_status: null },
  { id: 9024, name: '#N-024', closed_at: null, cancelled_at: null, fulfillment_status: 'partial' },
];
const products = [
  { id: 7811, title: 'North Cup', handle: 'north-cup', variants: [
    { id: 8801, product_id: 7811, sku: 'NC-MOSS-250', title: 'Moss / 250 ml' },
    { id: 8802, product_id: 7811, sku: 'NC-MOSS-500', title: 'Moss / 500 ml' },
  ] },
  { id: 7812, title: 'North Cup Gift', handle: 'north-cup-gift', variants: [
    { id: 8803, product_id: 7812, sku: 'NC-GIFT-250', title: 'Gift / 250 ml' },
  ] },
];
const requests = [];
const fixture = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const [, store, date, resource] = /^\/([^/]+)\/admin\/api\/([^/]+)\/([^/]+)\.json$/.exec(url.pathname) ?? [];
  const authenticated = Boolean(credentials[store] && req.headers['x-shopify-access-token'] === credentials[store]);
  let status = 404;
  let body = { error: 'unknown fixture route' };
  if (req.method === 'GET' && date === '2026-04' && shops[store]) {
    status = authenticated ? 200 : 401;
    if (!authenticated) body = { error: 'wrong store token' };
    else if (resource === 'shop') body = { shop: shops[store] };
    else if (resource === 'orders') {
      const filter = url.searchParams.get('status');
      body = { orders: filter === 'open' ? orders.filter(row => !row.closed_at && !row.cancelled_at) : orders };
    } else if (resource === 'products') body = { products };
    else { status = 404; body = { error: 'unknown fixture resource' }; }
  }
  requests.push({ method: req.method, store, date, resource, query: Object.fromEntries(url.searchParams),
    authenticated, status, body });
  res.writeHead(status, {'content-type': 'application/json'}).end(JSON.stringify(body));
});
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + fixture.address().port;
let key;
let current;
let stage = 'workspace-setup';
let browser;
async function api(path, { method = 'GET', status = 200, body, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? { 'x-subkit-csrf': csrf ?? '' } : key ? { authorization: 'Bearer ' + key } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const capture = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await capture(base + path, options);
  if (current) current.http.push({ method, route: path, expected: status, actual: result.status, code: result.data?.code });
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}

async function signIn() {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium', args: ['--no-sandbox','--no-proxy-server'] });
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await api('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  return { page, csrf };
}

async function runRecipe(recipeName, store, session) {
  stage = 'catalog';
  const catalog = await api('/v1/connector-templates/shopify/recipes/' + recipeName);
  assert.deepEqual(catalog.workflow, released.recipes.find(row => row.slug === recipeName).workflow);
  assert.equal(catalog.workflow.steps.length, 1);
  stage = 'bind';
  const definition = { ...installRecipe(catalog, 'shopify', connectors[store].id),
    slug: 'qa-shopify-' + recipeName + '-' + store };
  current.definitions.push({ published: catalog.workflow, bound: definition });
  const count = requests.length;
  stage = 'save';
  const draft = await api('/v1/workflows/drafts', { method: 'POST', status: 201, body: { definition } });
  const path = '/v1/workflows/' + draft.workflow_id;
  stage = 'review';
  const review = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  stage = 'effects';
  assert.equal(requests.length, count, 'review must cause no provider call');
  stage = 'review';
  assert.ok(!review.manifest?.issues?.some(issue => issue.code === 'missing_binding'), 'the bound recipe must not miss its connector');
  stage = 'activate';
  await api(path + '/activate-draft', { ...session, method: 'POST', body: {
    workflow_version_id: draft.version_id, expected_manifest_digest: review.digest,
    execution_environment: 'dev', expected_current_version_id: null,
  } });
  stage = 'effects';
  assert.equal(requests.length, count, 'approval must cause no provider call');
  stage = 'run';
  const run = await api('/v1/executions', { method: 'POST', body: { source: 'saved', workflow_id: draft.workflow_id,
    input: {}, idempotency_key: definition.slug } });
  const runPath = '/v1/executions/' + run.execution_id;
  const [detail, steps] = await Promise.all([api(runPath), api(runPath + '/steps')]);
  const persisted = (steps.items ?? steps)[0];
  current.executions.push({ workflow: draft.workflow_id, version: draft.version_id, digest: review.digest,
    id: run.execution_id, status: run.status, persisted: detail.status, step: persisted?.status,
    output: run.output, persistedOutput: persisted?.output_preview });
  assert.equal(run.status, 'succeeded');
  assert.equal(detail.status, 'succeeded');
  assert.equal(persisted.status, 'succeeded');
  const calls = requests.slice(count);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].store, store);
  assert.equal(calls[0].status, 200);
  assert.equal(calls[0].authenticated, true);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].date, '2026-04');
  return { calls, output: run.output, persistedOutput: persisted.output_preview };
}

function find(node, key) {
  if (!node || typeof node !== 'object') return undefined;
  if (Object.hasOwn(node, key)) return node[key];
  return Object.values(node).map(value => find(value, key)).find(value => value !== undefined);
}
async function goal(id, exercise) {
  current = Object.assign(report.cases.find(row => row.id === id), { http: [], definitions: [], executions: [] });
  const before = requests.length;
  stage = 'prerequisite';
  try {
    await exercise();
    current.status = 'passed';
  } catch (error) {
    current.status = verdictFor(error, stage);
    current.stopped_at = stage;
    current.error = errorText(error);
    process.exitCode = 1;
  } finally {
    current.wire = requests.slice(before);
    current = undefined;
  }
}

const connectors = {};
try {
  const initialized = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'merchant-operator@example.test',
    tenant_name: 'Synthetic merchant operations', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  key = initialized.api_key;
  key = (await api('/v1/identity/api-keys', { method: 'POST', status: 201, body: {
    owner_kind: 'user', owner_id: initialized.user_id, name: 'Synthetic merchant operations',
  } })).plaintext_key;
  await api('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } });
  stage = 'sign-in';
  const session = await signIn();
  stage = 'connector-setup';
  assert.equal(released.auth_options[0].param_name, 'X-Shopify-Access-Token');
  assert.match(released.base_url, /\/admin\/api\/2026-04$/);
  for (const [slug, token] of Object.entries(credentials)) {
    const connector = await api('/v1/connectors', { method: 'POST', status: 201, body: {
      name: shops[slug].name, slug, template_slug: 'shopify', template_source: 'builtin',
      driver: 'http', auth_type: 'header', environment: 'dev', base_url: origin + '/' + slug + '/admin/api/2026-04',
    } });
    await api('/v1/connectors/' + connector.id + '/credentials', { method: 'POST', status: 201,
      body: { mode: 'header', headers: { 'X-Shopify-Access-Token': token } } });
    connectors[slug] = connector;
  }
  await goal('shopify-identify-correct-store', async () => {
    for (const store of Object.keys(shops)) {
      const result = await runRecipe('shop-info', store, session);
      assert.equal(result.calls[0].resource, 'shop');
      assert.deepEqual(find(result.output, 'shop'), shops[store]);
      assert.deepEqual(find(result.persistedOutput, 'shop'), shops[store]);
    }
  });
  await goal('shopify-fulfillment-select-open-orders', async () => {
    const result = await runRecipe('list-orders', 'north-trading', session);
    assert.equal(result.calls[0].resource, 'orders');
    assert.deepEqual(result.calls[0].query, { status: 'open', limit: '50' });
    for (const output of [result.output, result.persistedOutput])
      assert.deepEqual(find(output, 'orders')?.map(row => [row.id, row.name]), [[9021, '#N-021'], [9024, '#N-024']]);
  });
  await goal('shopify-reconcile-product-variant-identities', async () => {
    const result = await runRecipe('list-products', 'north-trading', session);
    assert.equal(result.calls[0].resource, 'products');
    assert.deepEqual(result.calls[0].query, { limit: '50' });
    for (const output of [result.output, result.persistedOutput])
      assert.deepEqual(find(output, 'products')?.flatMap(row => row.variants.map(v => [row.id, v.product_id, v.id, v.sku])),
        [[7811, 7811, 8801, 'NC-MOSS-250'], [7811, 7811, 8802, 'NC-MOSS-500'], [7812, 7812, 8803, 'NC-GIFT-250']]);
  });
} catch (error) {
  report.fixtureError = errorText(error);
  explainUnreached(report.cases, { stage, error: report.fixtureError });
  process.exitCode = 1;
} finally {
  report.finished = new Date().toISOString();
  writeFileSync(join(evidence, 'business-receipt.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await new Promise(resolve => fixture.close(resolve));
}
