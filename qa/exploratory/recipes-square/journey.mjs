import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { merchantFixture } from './merchant.mjs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const { QA_BASE: base, QA_RUNTIME: runtime, QA_HISTORY_OUTPUT: evidence, QA_SQUARE_SOURCE: source } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const released = JSON.parse(readFileSync(source, 'utf8')).find(row => row.slug === 'square');
const report = { release: process.env.QA_RELEASE_TAG, started: new Date().toISOString(), cases: [] };
const { fixture, requests, book, token } = merchantFixture();
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + fixture.address().port;
let key;
let current;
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

function find(node, key) {
  if (!node || typeof node !== 'object') return undefined;
  if (Object.hasOwn(node, key)) return node[key];
  return Object.values(node).map(value => find(value, key)).find(value => value !== undefined);
}
async function goal(id, expected, exercise) {
  current = { id, expected, http: [], definitions: [], executions: [] };
  report.cases.push(current);
  const before = requests.length;
  try {
    await exercise();
    current.status = current.shippedRefusals ? 'failed' : 'passed';
    if (current.shippedRefusals) current.configuredControl = 'passed';
  } catch (error) {
    current.status = current.shippedRefusals ? 'failed' : 'inconclusive';
    if (current.shippedRefusals) current.configuredControl = 'not-met';
    current.error = String(error.message).split('\n').slice(0, 10).join('\n');
    process.exitCode = 1;
  } finally {
    current.wire = requests.slice(before);
    current = undefined;
  }
}

let session;
let connector;
async function recipe(slug, input = {}, configured = false) {
  const stock = await api('/v1/connector-templates/square/recipes/' + slug);
  assert.deepEqual(stock.workflow, released.recipes.find(r => r.slug === slug).workflow);
  const { url, ...step } = stock.workflow.steps[0];
  const prefix = '${connector.square.base_url}';
  assert.ok(url.startsWith(prefix + '/'));
  const bound = { ...step, path: url.slice(prefix.length), connector_id: connector.id,
    ...(configured ? { boundary: { variables: {}, max_body_bytes: 4096, max_calls: 1 } } : {}) };
  const definition = { ...stock.workflow, steps: [bound], slug: 'qa-square-' + slug + '-' + randomUUID().slice(0, 8) };
  const attempt = { slug, configured, input, published: stock.workflow, definition };
  current.definitions.push(attempt);
  const count = requests.length;
  try {
    const draft = await api('/v1/workflows/drafts', { method: 'POST', status: 201, body: { definition } });
    const path = '/v1/workflows/' + draft.workflow_id;
    const preview = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
    attempt.approval = { workflow: draft.workflow_id, version: draft.version_id, digest: preview.digest,
      refusals: preview.request_refusals };
    const approval = { workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest, execution_environment: 'dev' };
    let authority;
    if (step.method === 'POST') {
      authority = await api(path + '/execution-authorities', { ...session, method: 'POST', status: 201, body: {
        ...approval, ...preview.suggested_bounds, max_runs: 1, activation: { expected_current_version_id: null },
      } });
    } else {
      await api(path + '/activate-draft', { ...session, method: 'POST', body: { ...approval, expected_current_version_id: null } });
    }
    assert.equal(requests.length, count, 'approval has no provider side effect');
    const execution = await api('/v1/executions', { method: 'POST', body: { source: 'saved', workflow_id: draft.workflow_id,
      input, idempotency_key: definition.slug, ...(authority && { execution_authority_id: authority.id }) } });
    const runPath = '/v1/executions/' + execution.execution_id;
    const detail = await api(runPath);
    const steps = await api(runPath + '/steps');
    const saved = (steps.items ?? steps)[0];
    attempt.execution = { id: execution.execution_id, status: execution.status, persisted: detail.status,
      output: execution.output, saved: saved?.output_preview, step: saved?.status, stepError: saved?.error };
    assert.equal(execution.status, 'succeeded');
    assert.equal(detail.status, 'succeeded');
    assert.equal(saved.status, 'succeeded');
    assert.equal(requests.length, count + 1);
    assert.equal(requests[count].authenticated, true);
    assert.equal(requests[count].version, '2025-01-22');
    return attempt.execution;
  } catch (error) {
    attempt.error = String(error.message).split('\n')[0];
    throw error;
  }
}

async function boundedRecipe(slug, input) {
  const count = requests.length;
  try {
    return await recipe(slug, input);
  } catch (error) {
    const last = current.http.at(-1);
    if (last?.code !== 'authority_effect_unbound' || last.actual !== 409) throw error;
    assert.equal(requests.length, count, 'no wire calls after stock approval refusal');
    current.shippedRefusals = [...(current.shippedRefusals ?? []), { slug, status: last.actual, code: last.code, providerCalls: 0 }];
    return recipe(slug, input, true);
  }
}

function same(result, key, expected, project = x => x) {
  assert.deepEqual(project(Array.isArray(result.output) ? result.output : find(result.output, key)), expected);
  assert.deepEqual(project(Array.isArray(result.saved) ? result.saved : find(result.saved, key)), expected);
}

try {
  const peers = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'square-operator@example.test',
    tenant_name: 'Harbor Market QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  key = peers.api_key;
  key = (await api('/v1/identity/api-keys', { method: 'POST', status: 201, body: {
    owner_kind: 'user', owner_id: peers.user_id, name: 'Synthetic Square operator',
  } })).plaintext_key;
  await api('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } });
  session = await signIn();
  connector = await api('/v1/connectors', { method: 'POST', status: 201, body: {
    name: 'Harbor Market Square', slug: 'harbor-square', template_slug: 'square', template_source: 'builtin',
    driver: 'http', auth_type: 'bearer', environment: 'dev', base_url: origin,
  } });
  await api('/v1/connectors/' + connector.id + '/credentials', { method: 'POST', status: 201,
    body: { mode: 'bearer', token } });
  report.seed = book();
  await goal('square-reconcile-location-sales', 'Match the correct merchant and two locations to two payments with the right order and amount.', async () => {
    same(await recipe('merchant-info'), 'merchant', ['MERCHANT-HARBOR'], rows => rows.map(r => r.id));
    same(await recipe('list-locations'), 'locations', ['LOC-UP', 'LOC-DN'], rows => rows.map(r => r.id));
    same(await recipe('list-payments'), 'payments', [['LOC-UP', 'ORD-101', 1300], ['LOC-DN', 'ORD-102', 1700]],
      rows => rows.map(r => [r.location_id, r.order_id, r.amount_money.amount]));
  });
  await goal('square-find-location-order', 'Uptown staff read ORD-101 without including Downtown order ORD-102.', async () => {
    same(await boundedRecipe('list-orders', { location_id: 'LOC-UP' }), 'orders', ['ORD-101'], rows => rows.map(r => r.id));
  });
  await goal('square-resolve-customer-identity', 'Select Ava Reed by exact synthetic email even though two customers share Reed.', async () => {
    same(await recipe('list-customers'), 'customers', 'CUS-2',
      rows => rows.find(r => r.email_address === 'ava.reed@example.test')?.id);
  });
  await goal('square-create-customer-record', 'Create one synthetic profile and preserve both existing records.', async () => {
    const before = book().customers;
    const input = { given_name: 'Ira', email_address: 'ira@example.test' };
    same(await boundedRecipe('create-customer', input), 'customer', { ...input, id: 'CUS-3' });
    assert.deepEqual(book().customers, [...before, { ...input, id: 'CUS-3' }]);
  });
  await goal('square-reconcile-location-stock', 'Match SKU SEA-SALT-50 to stock counts 4 Uptown and 9 Downtown.', async () => {
    same(await recipe('list-catalog-items'), 'objects', 'VAR-01',
      rows => rows[0].item_data.variations.find(v => v.item_variation_data.sku === 'SEA-SALT-50')?.id);
    same(await boundedRecipe('inventory-counts', { catalog_object_ids: ['VAR-01'] }), 'counts',
      [['LOC-UP', '4'], ['LOC-DN', '9']], rows => rows.map(r => [r.location_id, r.quantity]));
  });
  await goal('square-find-location-staff', 'Find Uptown staff assignment without including Downtown staff.', async () => {
    same(await boundedRecipe('list-team-members', { location_id: 'LOC-UP' }), 'team_members', ['STAFF-1'], rows => rows.map(r => r.id));
  });
  await goal('square-refund-intended-payment', 'Post one 250-cent synthetic refund to PAY-101 and leave the sibling unchanged.', async () => {
    const input = { payment_id: 'PAY-101', amount: 250, currency: 'USD', idempotency_key: 'refund-uptown-101' };
    const before = book();
    try {
      same(await boundedRecipe('refund-payment', input), 'refund', ['REF-101', 'PAY-101', 250],
        r => [r.id, r.payment_id, r.amount_money.amount]);
      assert.equal(book().refunds.length, 1);
      assert.equal(book().payments[0].refunded_money.amount, 250);
    } finally {
      current.book = { before: { payments: before.payments, refunds: before.refunds },
        after: { payments: book().payments, refunds: book().refunds } };
      assert.deepEqual(book().payments[1], before.payments[1]);
    }
  });
} catch (error) {
  report.fixtureError = String(error.message).split('\n')[0];
  process.exitCode = 1;
} finally {
  report.finished = new Date().toISOString();
  writeFileSync(join(evidence, 'business-receipt.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await new Promise(resolve => fixture.close(resolve));
}
