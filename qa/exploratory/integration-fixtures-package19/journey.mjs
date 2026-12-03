import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';

const base = process.env.QA_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: PIN.version, cases: [] };
let stage = 'sign-in';
let current;
let receipt;

async function http(path, { method = 'GET', body, status = 200, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? (csrf ? { 'x-subkit-csrf': csrf } : {}) : { authorization: 'Bearer ' + key }),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await fetch(base + path, { ...options, signal: AbortSignal.timeout(25000) })
    .then(async response => ({ status: response.status, data: await response.json().catch(() => null) }));
  receipt?.({ method, path: path.split('?')[0], status: result.status });
  if (result.status !== status) {
    const error = new Error('Unexpected HTTP response');
    const code = result.data?.code;
    error.proof = { path, expected_status: status, actual_status: result.status,
      ...(/^[a-z_]{1,64}$/.test(code ?? '') ? { code } : {}) };
    throw error;
  }
  return result.data;
}

async function signIn(browser) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await http('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  return { page, csrf };
}


const cases = [
  {
    id: 'integration-inbound-allow-list-preserves-localized-payload',
    expected: 'A valid unmatched type receives 401 event_not_subscribed. A valid matching type persists its exact body, type and epoch timestamp.',
    contract: 'apps/engine/src/knowledge/seeds/webhooks-and-triggers.md:45-72',
  },
  {
    id: 'integration-inbound-delete-stops-old-slug-keeps-sibling',
    expected: 'Deleting one binding returns deleted:true. Its public URL returns 404 not_found, while a separately signed sibling starts one new execution.',
    contract: 'apps/engine/src/knowledge/seeds/webhooks-and-triggers.md:43-60,94-97',
  },
];
const roundTwo = [
  {
    id: 'integration-inbound-retain-trigger-url-after-workflow-rename',
    expected: 'Renaming the active workflow retains the same trigger binding and public slug. The same URL still starts one successful execution.',
    contract: 'apps/engine/src/knowledge/seeds/webhooks-and-triggers.md:121-125; apps/engine/src/knowledge/seeds/rest-api.md:177-181',
  },
  {
    id: 'integration-inbound-expired-event-can-be-resent-fresh',
    expected: 'A correctly signed event older than five minutes returns 401 timestamp_outside_window with no execution. A freshly signed event with the same ID executes once.',
    contract: 'apps/engine/src/knowledge/seeds/webhooks-and-triggers.md:49-59,72; Standard Webhooks specification: timestamp validation',
  },
];
const roundThree = [{
  id: 'integration-inbound-workflow-delete-retires-trigger-endpoint',
  expected: 'Deleting the owning workflow removes its reverse-bound webhook. The former URL returns 404 not_found and an independent control URL still starts a run.',
  contract: 'apps/engine/src/knowledge/seeds/webhooks-and-triggers.md:43-60,121-127; apps/engine/src/knowledge/seeds/rest-api.md:177-180',
}];
const round = { 2: roundTwo, 3: roundThree }[process.env.QA_PACKAGE19_ROUND] ?? cases;
const allowed = 'order.ready';
const message = 'Grüße aus Zürich · 東京 · 👩🏽‍💻';

async function runCase(spec, session, index) {
  current = { ...spec, requests: [], operations: [], status: 'blocked' };
  report.cases.push(current);
  receipt = row => current.requests.push(row);
  stage = 'fixture-approval';
  const slug = 'qa-package19-' + index;
  const rename = spec === roundTwo[0];
  const expired = spec === roundTwo[1];
  const retire = spec === roundThree[0];
  async function prepare(slug, trigger) {
    const draft = await http('/v1/workflows/drafts', { method: 'POST', status: 201, body: { definition: {
      name: slug,
      slug,
      ...(trigger ? { trigger: { kind: 'webhook', source: 'qa-loopback', verify: 'none', events: [allowed] } } : {}),
      steps: [{ id: 'echo', kind: 'transform', language: 'javascript',
        expression: 'return { result_markdown: input.input.body.message };' }],
    } } });
    const workflow = '/v1/workflows/' + draft.workflow_id;
    const preview = await http(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=prod');
    await http(workflow + '/execution-authorities', { ...session, method: 'POST', status: 201, body: {
      workflow_version_id: draft.version_id, execution_environment: 'prod', expected_manifest_digest: preview.digest,
      valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
      max_runs: 5, activation: { expected_current_version_id: null },
    } });
    return { draft, workflow };
  }
  const { draft, workflow } = await prepare(slug, rename || retire);
  async function bind(suffix, events) {
    const endpoint = slug + '-' + suffix;
    const secret = randomBytes(32).toString('hex');
    const binding = await http('/v1/webhooks/inbound', { method: 'POST', status: 201, body: {
      slug: endpoint, workflow_id: draft.workflow_id, verifier: 'standard', secret,
      ...(events ? { native_verifier_config: { events } } : {}),
    } });
    const found = await http('/v1/webhooks/inbound/' + binding.id);
    assert.equal(found.slug, endpoint);
    assert.equal(found.active, true);
    return { id: binding.id, endpoint, secret };
  }
  const ids = async () => {
    const found = await http('/v1/executions?workflow_id=' + draft.workflow_id);
    return found.items.map(row => row.id ?? row.execution_id).sort();
  };
  async function send(binding, id, type, timestamp = Math.floor(Date.now() / 1000)) {
    const body = { message, local_time: '2026-11-24T10:00:00+01:00' };
    const raw = JSON.stringify(body);
    const signature = createHmac('sha256', binding.secret).update(id + '.' + timestamp + '.' + raw).digest('base64');
    const path = '/v1/hooks/' + binding.endpoint;
    const response = await fetch(base + path, { method: 'POST', body: raw, signal: AbortSignal.timeout(20000), headers: {
      'content-type': 'application/json', 'webhook-id': id, 'webhook-type': type,
      'webhook-timestamp': String(timestamp), 'webhook-signature': 'v1,' + signature,
    } });
    receipt({ method: 'POST', path, status: response.status });
    const data = await response.json();
    const operation = { path, id, type, timestamp, body, status: response.status, data };
    current.operations.push(operation);
    return operation;
  }
  async function reopen(delivery, expectedDraft = draft) {
    assert.equal(delivery.status, 200);
    assert.equal(delivery.data.accepted, true);
    assert.equal(delivery.data.webhook_id, delivery.id);
    const id = delivery.data.execution_id;
    assert.ok(id);
    const path = '/v1/executions/' + id;
    let record;
    for (let attempt = 0; attempt < 50; attempt++) {
      record = await http(path);
      if (!['queued', 'running', 'pending'].includes(record.status)) break;
      await delay(300);
    }
    const input = { id: record.input?.id, type: record.input?.type, timestamp: record.input?.timestamp, body: record.input?.body };
    current.operations.push({ execution_id: id, status: record.status, input, output: record.result_markdown,
      workflow_version_id: record.workflow_version_id });
    assert.equal(record.status, 'succeeded');
    assert.equal(record.workflow_version_id, expectedDraft.version_id);
    assert.deepEqual(input, { id: delivery.id, type: delivery.type, timestamp: delivery.timestamp, body: delivery.body });
    assert.equal(record.result_markdown, message);
    return id;
  }
  assert.deepEqual(await ids(), []);
  if (retire) {
    const control = await prepare(slug + '-control', true);
    async function triggerFor(expectedDraft) {
      const result = await http('/v1/webhooks/inbound');
      return result.items.filter(row => row.workflow_id === expectedDraft.workflow_id)
        .map(({ id, slug, active, origin }) => ({ id, endpoint: slug, active, origin }));
    }
    const initial = await triggerFor(draft);
    const siblings = await triggerFor(control.draft);
    assert.equal(initial.length, 1);
    assert.equal(siblings.length, 1);
    const owner = { ...initial[0], secret: 'unused-local-fixture-key' };
    const sibling = { ...siblings[0], secret: 'unused-local-fixture-key' };
    assert.equal(owner.origin, 'trigger');
    assert.equal(sibling.origin, 'trigger');
    await reopen(await send(owner, 'before-workflow-delete', allowed));
    stage = 'workflow-delete';
    await http(workflow, { method: 'DELETE', status: 204 });
    const retired = await send(owner, 'after-workflow-delete', allowed);
    const active = await reopen(await send(sibling, 'control-after-workflow-delete', allowed), control.draft);
    current.retirement = {
      old_bindings: initial, remaining_bindings: await triggerFor(draft),
      control_bindings_before: siblings, control_bindings_after: await triggerFor(control.draft),
      control_execution: active, former_execution_ids: await ids(),
    };
    assert.equal(retired.status, 404);
    assert.equal(retired.data.error, 'not_found');
    assert.deepEqual(current.retirement.remaining_bindings, []);
    assert.deepEqual(current.retirement.control_bindings_after, siblings);
    assert.ok(!retired.data.execution_id);
    assert.ok(current.retirement.former_execution_ids.length <= 1);
  } else if (rename) {
    stage = 'workflow-rename';
    async function bindings() {
      const result = await http('/v1/webhooks/inbound');
      return result.items.filter(row => row.workflow_id === draft.workflow_id)
        .map(({ id, slug, active, origin }) => ({ id, slug, active, origin }));
    }
    const initial = await bindings();
    current.initial_bindings = initial;
    assert.equal(initial.length, 1);
    assert.equal(initial[0].active, true);
    assert.equal(initial[0].origin, 'trigger');
    const sender = { endpoint: initial[0].slug, secret: 'unused-loopback-key' };
    const before = await reopen(await send(sender, 'before-rename', allowed));
    const patch = await http(workflow + '/metadata', { method: 'PATCH', body: { slug: slug + '-renamed', name: 'Renamed integration fixture' } });
    const reopened = await http(workflow);
    current.rename = { patch_slug: patch.slug, reopened_slug: reopened.slug, bindings: await bindings() };
    const after = await reopen(await send(sender, 'after-rename', allowed));
    assert.equal(reopened.slug, slug + '-renamed');
    assert.deepEqual(current.rename.bindings, initial);
    assert.deepEqual(await ids(), [before, after].sort());
  } else if (expired) {
    const binding = await bind('freshness');
    stage = 'event-freshness';
    const stale = await send(binding, 'same-event', allowed, Math.floor(Date.now() / 1000) - 305);
    const afterStale = await ids();
    const fresh = await reopen(await send(binding, 'same-event', allowed));
    current.execution_inventory = { after_stale: afterStale, final: await ids() };
    assert.equal(stale.status, 401);
    assert.equal(stale.data.reason, 'timestamp_outside_window');
    assert.deepEqual(afterStale, []);
    assert.deepEqual(current.execution_inventory.final, [fresh]);
  } else if (index === 0) {
    const binding = await bind('filtered', [allowed]);
    stage = 'event-filter';
    const negative = await send(binding, 'unmatched', 'order.cancelled');
    const afterNegative = await ids();
    const positive = await reopen(await send(binding, 'matched', allowed));
    current.execution_inventory = { after_negative: afterNegative, final: await ids() };
    assert.equal(negative.status, 401);
    assert.equal(negative.data.reason, 'event_not_subscribed');
    assert.deepEqual(afterNegative, []);
    assert.deepEqual(current.execution_inventory.final, [positive]);
  } else {
    const removed = await bind('removed');
    const sibling = await bind('sibling');
    stage = 'binding-removal';
    const before = await reopen(await send(removed, 'before-deletion', allowed));
    const deletion = await http('/v1/webhooks/inbound/' + removed.id, { method: 'DELETE' });
    current.deletion = deletion;
    const negative = await send(removed, 'after-deletion', allowed);
    const afterNegative = await ids();
    const positive = await reopen(await send(sibling, 'sibling-after-deletion', allowed));
    current.execution_inventory = { after_negative: afterNegative, final: await ids() };
    assert.equal(deletion.deleted, true);
    assert.equal(negative.status, 404);
    assert.equal(negative.data.error, 'not_found');
    assert.deepEqual(afterNegative, [before]);
    assert.deepEqual(current.execution_inventory.final, [before, positive].sort());
  }
  current.status = 'passed';
}

try {
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    const session = await signIn(browser);
    for (const [index, spec] of round.entries()) {
      try {
        await runCase(spec, session, index);
      } catch (error) {
        current.status = stage === 'fixture-approval' ? 'blocked' : 'failed';
        current.diagnostic = { stage, kind: error.name, ...error.proof,
          assertion: error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0] };
      }
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  report.diagnostic = { stage, kind: error.name, ...error.proof };
} finally {
  report.status = report.diagnostic ? 'blocked' : report.cases.every(row => row.status === 'passed') ? 'passed' : 'failed';
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report.cases.map(({id, status, diagnostic}) => ({id, status, diagnostic}))));
}
process.exitCode = report.status === 'passed' ? 0 : 1;
