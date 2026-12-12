import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const env = process.env;
const now = () => new Date().toISOString();
const concurrent = env.QA_RECIPE_MODE === 'concurrent-edit';
const paging = env.QA_RECIPE_MODE === 'page-boundary';
const expected = {
  contract: 'apps/engine/src/connectors/templates.json:5265,5272,5286-5298 at f42b9ea4e25ea0922a51940aac8b40a023ce3231',
  ...(concurrent && {
    edit_contract: 'apps/engine/src/api/operations/workflow-drafts.ts:23-31,139-145,230-240 at f42b9ea4e25ea0922a51940aac8b40a023ce3231',
    edit_effect: 'One HTTP 200 save and one HTTP 409 draft_conflict. The validated winner alone reaches the receiver.',
  }),
  exposed_zones: paging ? Array.from({ length: 51 }, (_, i) => 'qa-zone-' + (i + 1)) : ['qa-visible-1', 'qa-visible-2'],
  excluded_zone: 'qa-excluded',
  receiver_path: '/client/v4/zones',
};
const report = { started: now(), expected, surface: 'HTTP', http: [], attempts: [] };
let key, browser, page, csrf;
for (const address of [env.QA_BASE, env.QA_RECEIVER]) {
  assert.equal(new URL(address).hostname, '127.0.0.1');
}

async function http(path, status, { method = 'GET', body, credential = key, signedBrowser = false } = {}) {
  const options = {
    method,
    headers: {
      ...(signedBrowser ? { 'x-subkit-csrf': csrf ?? '' } : credential ? { authorization: 'Bearer ' + credential } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  };
  const request = async (url, init) => {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json() };
  };
  const response = signedBrowser ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, options);
    return { status: response.status, data: await response.json() };
  }, { path, options }) : await request(env.QA_BASE + path, options);
  const { data } = response;
  report.http.push({ at: now(), method, path: path.split('?')[0], status: response.status,
    code: data.code ?? null });
  if (status === null) return response;
  assert.equal(response.status, status, method + ' ' + path + ' [' + (data.code ?? 'no code') + ']');
  return data;
}

async function receiver(path = '/state', token) {
  const response = await fetch(env.QA_RECEIVER + path, {
    headers: token ? { authorization: 'Bearer ' + token } : {},
    signal: AbortSignal.timeout(5000),
  });
  return { status: response.status, body: await response.json() };
}

async function run(definition, variant, savedDraft) {
  const row = { variant, stage: 'draft' };
  report.attempts.push(row);
  const offset = (await receiver()).body.calls.length;
  try {
    const draft = savedDraft ?? await http('/v1/workflows/drafts', 201, { method: 'POST', body: { definition } });
    const workflow = '/v1/workflows/' + draft.workflow_id;
    row.stage = 'activation';
    const preview = await http(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200);
    await http(workflow + '/activate-draft', 200, { method: 'POST', signedBrowser: true, body: {
      workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
      execution_environment: 'dev', expected_current_version_id: null,
    } });
    row.stage = 'execution';
    const start = await http('/v1/executions', 200, { method: 'POST', body: {
      source: 'saved', workflow_id: draft.workflow_id, input: {}, idempotency_key: definition.slug,
    } });
    assert.ok(start.execution_id);
    row.execution_id = start.execution_id;
    const path = '/v1/executions/' + start.execution_id;
    let detail;
    for (let i = 0; i < 35; i++) {
      detail = await http(path, 200);
      if (!['queued', 'pending', 'running'].includes(detail.status)) break;
      await pause(200);
    }
    const stepDetail = await http(path + '/steps', 200);
    const steps = stepDetail.items ?? stepDetail;
    row.execution = { status: detail.status, version: detail.workflow_version_id,
      output: detail.output, steps: steps.map(s => ({
        id: s.step_key, status: s.status, output: s.output_preview, error_code: s.error?.code,
      })) };
    row.stage = 'effect';
    assert.equal(detail.workflow_version_id, draft.version_id);
    assert.equal(detail.status, 'succeeded');
    const output = JSON.stringify([detail.output, row.execution.steps]);
    for (const id of expected.exposed_zones) assert.ok(output.includes(id), 'Missing zone ' + id);
    assert.ok(!output.includes(expected.excluded_zone), 'Excluded zone present');
    if (paging) {
      const zones = row.execution.steps.find(step => step.id === 'list_zones').output;
      assert.deepEqual(zones.map(zone => zone.id), expected.exposed_zones);
    }
    row.passed = true;
  } catch (error) {
    row.diagnostic = String(error.message);
    row.passed = false;
  } finally {
    row.receiver = (await receiver()).body.calls.slice(offset);
  }
  if (row.passed) {
    row.passed = row.receiver.length === (paging ? 2 : 1) && row.receiver.every((call, index) =>
      call.path === expected.receiver_path && call.method === 'GET' && call.authenticated &&
      call.query.per_page === '50' && (!paging || call.query.page === String(index + 1)));
    if (!row.passed) row.diagnostic = 'Independent receiver did not record the expected authenticated zone requests.';
  }
  return row;
}

async function checkPageBoundary(template, connector) {
  const { url: unusedUrl, ...step } = template.workflow.steps[0];
  const bound = { ...step, connector_id: connector.id, path: '/zones' };
  const make = (slug, request) => ({ ...template.workflow, slug, steps: [request] });
  const control = await run(make('qa-cloudflare-page-selector', {
    ...bound, pagination: { ...bound.pagination, items_path: 'result' },
  }), 'response-selector-control');
  const stock = await run(make('qa-cloudflare-page-stock', bound), 'shipped-pagination');
  const missingPage = stock.execution?.status === 'succeeded' &&
    stock.execution.steps[0].output?.length === 0 && stock.receiver.length === 1 &&
    stock.receiver[0].authenticated && stock.receiver[0].status === 200 &&
    stock.receiver[0].query.page === '1';
  report.verdict_before_log_check = control.passed ?
    (stock.passed ? 'passed' : missingPage ? 'failed' : 'inconclusive') : 'inconclusive';
  if (!missingPage) return;
  const [navigation, detail] = await Promise.all([
    page.goto(env.QA_BASE + '/cockpit/runs/' + stock.execution_id),
    page.waitForResponse(response => new URL(response.url()).pathname === '/v1/executions/' + stock.execution_id),
  ]);
  report.http.push({ at: now(), method: 'GET', path: '/cockpit/runs/' + stock.execution_id,
    status: navigation.status() }, { at: now(), method: 'GET', path: '/v1/executions/' + stock.execution_id,
    status: detail.status() });
  const stepsToggle = page.getByTestId('run-detail-steps-toggle'); if (await stepsToggle.getAttribute('aria-expanded') === 'false') await stepsToggle.click();
  await page.getByTestId('run-detail-step-0').click();
  const technical = page.getByTestId('run-step-technical');
  await technical.getByText('Technical details', { exact: true }).first().click();
  const output = technical.getByTestId('run-step-output');
  assert.match(await output.innerText(), /\[\]/);
  await page.getByTestId('run-step-sheet').screenshot({ path: join(env.QA_RESULTS, 'cockpit-empty-zone-output.png') });
  report.cockpit = { rendered: await output.innerText(), captured_at: now(), execution_id: stock.execution_id };
}

async function compete(template, connector, observer) {
  const definition = { ...template.workflow, slug: 'qa-cloudflare-edited' };
  const { url: unusedUrl, ...step } = definition.steps[0];
  definition.steps = [{ ...step, connector_id: connector.id, path: '/zones',
    pagination: { ...step.pagination, items_path: 'result' },
  }];
  const created = await http('/v1/workflows/drafts', 201, { method: 'POST', body: { definition } });
  const route = '/v1/workflows/' + created.workflow_id + '/draft';
  const initial = await http(route, 200, { credential: observer });
  assert.equal(initial.version_id, created.version_id);
  const before = (await receiver()).body.calls.length;
  const edits = ['name', 'status'].map(order => ({
    ...definition, steps: [{ ...definition.steps[0], query: { ...step.query, order } }],
  }));
  const [first, second] = await Promise.all(edits.map((edit, index) => http(route, null, {
    method: 'PUT', credential: index === 0 ? key : observer,
    body: { definition: edit, expected_draft_version_id: created.version_id, expected_current_version_id: null },
  })));
  const reopened = await http(route, 200);
  report.edits = {
    initial_version: created.version_id,
    receipts: [first, second].map(r => ({ status: r.status, version_id: r.data.version_id,
      reason: r.data.details?.reason ?? r.data.reason ?? null })),
    reopened_version: reopened.version_id,
    reopened_order: reopened.definition.steps[0].query.order,
    calls_before_activation: (await receiver()).body.calls.length - before,
  };
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  const winner = first.status === 200 ? first : second;
  const loser = first.status === 409 ? first : second;
  const expectedOrder = first.status === 200 ? 'name' : 'status';
  assert.equal(loser.data.details?.reason ?? loser.data.reason, 'draft_conflict');
  assert.equal(reopened.version_id, winner.data.version_id);
  assert.equal(reopened.definition.steps[0].query.order, expectedOrder);
  assert.equal(report.edits.calls_before_activation, 0);
  const execution = await run(reopened.definition, 'reopened-winning-draft',
    { ...reopened, workflow_id: created.workflow_id });
  assert.equal(execution.passed, true);
  assert.equal(execution.receiver[0].query.order, expectedOrder);
  report.verdict_before_log_check = 'passed';
}

try {
  const boot = await http('/v1/bootstrap/complete', 200, { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'dns-operator@example.test',
    tenant_name: 'Synthetic DNS operator', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  key = (await http('/v1/identity/api-keys', 201, { method: 'POST', credential: boot.api_key,
    body: { owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic DNS operator' },
  })).plaintext_key;
  await http('/v1/settings/egress.mode', 200, { method: 'PUT', body: { value: 'permissive' } });
  for (let i = 0; i < 25; i++) {
    if ((await http('/v1/settings/egress.mode', 200)).value === 'permissive') break;
    await pause(200);
  }
  assert.equal((await http('/v1/settings/egress.mode', 200)).value, 'permissive');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  page = await browser.newPage();
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/v1/identity/login/start'),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  report.http.push({ at: now(), method: 'POST', path: '/v1/identity/login/start', status: login.status() });
  assert.equal(login.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({ timeout: 15000 });
  if (await skip.isVisible() && !concurrent) await skip.click();
  csrf = (await http('/v1/cockpit/bootstrap', 200, { signedBrowser: true })).csrf_token;
  assert.ok(csrf);
  const template = await http('/v1/connector-templates/cloudflare/recipes/list-zones', 200);
  const connector = await http('/v1/connectors', 201, { method: 'POST', body: {
    name: 'Synthetic Cloudflare', slug: 'cloudflare', driver: 'http', environment: 'dev',
    auth_type: 'bearer', base_url: 'http://fixture:8081/client/v4',
    template_slug: 'cloudflare', template_source: 'builtin',
  } });
  await http('/v1/connectors/' + connector.id + '/credentials', 201, {
    method: 'POST', body: { mode: 'bearer', token: env.QA_ZONE_TOKEN },
  });
  const negative = await receiver(expected.receiver_path + '?per_page=50');
  assert.equal(negative.status, 403);
  assert.equal(negative.body.errors[0].code, 9109);
  assert.ok(!JSON.stringify(negative.body).includes(expected.exposed_zones[0]));
  report.negative_control = {
    status: negative.status, error_code: negative.body.errors[0].code,
    sample_excluded: !JSON.stringify(negative.body).includes(expected.exposed_zones[0]),
  };
  if (concurrent) {
    const observer = (await http('/v1/identity/api-keys', 201, { method: 'POST', credential: boot.api_key,
      body: { owner_kind: 'user', owner_id: boot.user_id, name: 'Second recipe editor session' },
    })).plaintext_key;
    await compete(template, connector, observer);
  } else if (paging) {
    await checkPageBoundary(template, connector);
  } else {
  const control = await run({ name: 'Explicit Cloudflare binding', slug: 'qa-cloudflare-explicit',
    steps: [{ kind: 'request', id: 'zones', method: 'GET', connector_id: connector.id,
      path: '/zones', query: { per_page: 50 }, side_effects: 'read' }],
  }, 'explicit-binding-control');
  const stock = await run({ ...template.workflow, slug: 'qa-cloudflare-stock' }, 'shipped');
  const unauthenticatedStock = stock.execution?.status === 'failed' &&
    stock.execution.steps.some(step => step.id === 'list_zones' && step.error_code === 'http_4xx') &&
    stock.receiver.length === 1 && stock.receiver[0].path === expected.receiver_path &&
    !stock.receiver[0].authenticated && stock.receiver[0].status === 403 &&
    stock.receiver[0].provider_code === 9109;
  report.verdict_before_log_check = control.passed ?
    (stock.passed ? 'passed' : unauthenticatedStock ? 'failed' : 'inconclusive') : 'inconclusive';
  if (unauthenticatedStock) {
    const [navigation, detail] = await Promise.all([
      page.goto(env.QA_BASE + '/cockpit/runs/' + stock.execution_id),
      page.waitForResponse(response => new URL(response.url()).pathname === '/v1/executions/' + stock.execution_id),
    ]);
    report.http.push({ at: now(), method: 'GET',
      path: '/cockpit/runs/' + stock.execution_id, status: navigation.status() });
    report.http.push({ at: now(), method: 'GET',
      path: '/v1/executions/' + stock.execution_id, status: detail.status() });
    await page.getByTestId('run-detail-steps-toggle').waitFor({ timeout: 12000 });
    const toggle = page.getByTestId('run-detail-steps-toggle'); if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    const step = page.getByTestId('run-detail-step-0');
    await step.waitFor({ timeout: 12000 });
    const rendered = await step.innerText();
    assert.match(rendered, /failed|fehlgeschlagen/i);
    await step.screenshot({ path: join(env.QA_RESULTS, 'cockpit-failed-zone-step.png') });
    report.cockpit = { rendered, captured_at: now(), execution_id: stock.execution_id };
  }
  }
} catch (error) {
  report.verdict_before_log_check = 'inconclusive';
  report.setup_diagnostic = String(error.message);
} finally {
  await browser?.close();
  report.finished = now();
  writeFileSync(join(env.QA_RESULTS, 'attempt.json'), JSON.stringify(report, null, 2) + '\n');
}
