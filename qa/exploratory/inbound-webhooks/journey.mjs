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


const string = { type: 'string', minLength: 1 };
const cases = [
  {
    name: 'invoice-review', goal: 'Classify paid invoices into the standard or finance-review queue.',
    type: 'invoice.paid', required: ['invoice_id', 'amount_cents', 'currency'],
    fields: { invoice_id: string, amount_cents: { type: 'integer', minimum: 1 }, currency: string },
    expression: `const e = input.input.body; const queue = e.amount_cents >= 100000 ? 'finance-review' : 'standard';
      return { result_markdown: e.invoice_id + ' → ' + queue + ' (' + e.amount_cents + ' ' + e.currency + ')' };`,
    events: [
      { id: 'paid-a1', body: { invoice_id: 'INV-201', amount_cents: 125000, currency: 'EUR' }, output: 'INV-201 → finance-review (125000 EUR)' },
      { id: 'paid-a2', body: { invoice_id: 'INV-202', amount_cents: 4100, currency: 'EUR' }, output: 'INV-202 → standard (4100 EUR)' },
    ],
    missing: { invoice_id: 'INV-INCOMPLETE', currency: 'EUR' },
  },
  {
    name: 'support-routing', goal: 'Route a newly opened support ticket to priority or general triage.',
    type: 'ticket.opened', required: ['ticket_id', 'severity'],
    fields: { ticket_id: string, severity: { enum: ['urgent', 'normal'] } },
    expression: `const e = input.input.body; return { result_markdown: e.ticket_id + ' → ' +
      (e.severity === 'urgent' ? 'priority-triage' : 'general-triage') };`,
    events: [
      { id: 'ticket-a1', body: { ticket_id: 'SUP-301', severity: 'urgent' }, output: 'SUP-301 → priority-triage' },
      { id: 'ticket-a2', body: { ticket_id: 'SUP-302', severity: 'normal' }, output: 'SUP-302 → general-triage' },
    ],
    missing: { ticket_id: 'SUP-INCOMPLETE' },
  },
];

async function inventory(flow) {
  const result = await http('/v1/executions?workflow_id=' + flow.workflow_id);
  return result.items.map(item => item.id ?? item.execution_id).sort();
}

async function runCase(spec, session) {
  current = { goal: spec.goal, name: spec.name,
    prerequisites: ['workspace admin browser session', 'finite exact workflow approval', 'signed Standard Webhooks sender'],
    input_contract: { required: spec.required, properties: spec.fields }, steps: [] };
  report.cases.push(current);
  stage = 'create-approve';
  const draft = await http('/v1/workflows/drafts', { method: 'POST', status: 201, body: { definition: {
    name: spec.name, slug: 'qa-' + spec.name,
    input_schema: { type: 'object', required: ['id', 'type', 'body'], properties: {
      id: string, type: { const: spec.type },
      body: { type: 'object', required: spec.required, properties: spec.fields },
    } },
    steps: [{ id: 'route', kind: 'transform', language: 'javascript', expression: spec.expression }],
  } } });
  const path = '/v1/workflows/' + draft.workflow_id;
  const preview = await http(path + '/versions/' + draft.version_id + '/authority-preview?environment=prod');
  const authority = await http(path + '/execution-authorities', { ...session, method: 'POST', status: 201, body: {
    workflow_version_id: draft.version_id, execution_environment: 'prod', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
    max_runs: 5, activation: { expected_current_version_id: null },
  } });
  current.workflow_id = draft.workflow_id;
  current.version_id = draft.version_id;
  current.authority_id = authority.id;
  const slug = 'qa-' + spec.name;
  const secret = 'whsec_' + randomBytes(32).toString('base64');
  async function bind(active) {
    const bound = await http('/v1/webhooks/inbound', { method: 'POST', status: 201,
      body: { slug, workflow_id: draft.workflow_id, verifier: 'standard', secret, active } });
    const reopened = await http('/v1/webhooks/inbound/' + bound.id);
    current.steps.push({ step: 'binding-readback', expected: { active }, actual: { id: reopened.id, active: reopened.active } });
    assert.equal(reopened.active, active);
    return bound;
  }
  async function replaceBinding(previous, active) {
    const deleted = await http('/v1/webhooks/inbound/' + previous.id, { method: 'DELETE' });
    assert.equal(deleted.deleted, true);
    return bind(active);
  }
  async function post(event, status) {
    const body = JSON.stringify(event.body);
    const timestamp = Math.floor(Date.now() / 1000);
    const token = createHmac('sha256', secret)
      .update(event.id + '.' + timestamp + '.' + body).digest('base64');
    const response = await fetch(base + '/v1/hooks/' + slug, { method: 'POST', body,
      signal: AbortSignal.timeout(20000), headers: {
        'content-type': 'application/json', 'webhook-id': event.id, 'webhook-type': spec.type,
        'webhook-timestamp': String(timestamp), 'webhook-signature': 'v1,' + token,
      } });
    const data = await response.json();
    const result = { http: response.status, event_id: event.id, type: spec.type, body: event.body,
      accepted: data.accepted, deduped: data.deduped, reason: data.reason,
      inbound_id: data.inbound_id, execution_id: data.execution_id };
    current.steps.push({ step: stage, expected_http: status, actual: result });
    assert.equal(response.status, status);
    return data;
  }
  async function verifyRun(event, expectedIds) {
    const accepted = await post(event, 200);
    assert.equal(accepted.accepted, true);
    assert.equal(accepted.webhook_id, event.id);
    const id = accepted.execution_id;
    assert.ok(id);
    const url = '/v1/executions/' + id;
    for (let attempt = 0; attempt < 50; attempt++) {
      const record = await http(url);
      if (!['queued', 'running', 'pending'].includes(record.status)) break;
      await delay(300);
    }
    const record = await http(url);
    const input = { id: record.input?.id, type: record.input?.type, body: record.input?.body };
    const rows = await inventory(draft);
    current.steps.push({ step: stage + '-reopen', expected: { status: 'succeeded', output: event.output },
      actual: { id, status: record.status, input, output: record.result_markdown, error_code: record.error?.code,
        version_id: record.workflow_version_id, execution_ids: rows } });
    assert.equal(record.status, 'succeeded');
    assert.equal(record.workflow_version_id, draft.version_id);
    assert.equal(record.execution_authority_id, authority.id);
    assert.deepEqual(input, { id: event.id, type: spec.type, body: event.body });
    assert.equal(record.result_markdown, event.output);
    assert.deepEqual(rows, [...expectedIds, id].sort());
    return id;
  }
  let binding = await bind(true);
  assert.deepEqual(await inventory(draft), []);
  stage = 'first-good-event';
  const first = await verifyRun(spec.events[0], []);
  stage = 'repeat-same-id';
  const duplicate = await post(spec.events[0], 200);
  assert.equal(duplicate.deduped, true);
  const remaining = await inventory(draft);
  current.steps.push({ step: stage + '-inventory', expected_execution_ids: [first], actual_execution_ids: remaining });
  assert.deepEqual(remaining, [first]);
  async function unchanged() {
    const found = await inventory(draft);
    current.steps.push({ step: stage + '-inventory', expected_execution_ids: [first], actual_execution_ids: found });
    assert.deepEqual(found, [first]);
  }
  stage = 'disabled-trigger';
  binding = await replaceBinding(binding, false);
  const inactive = await post({ ...spec.events[1], id: 'disabled-' + spec.name }, 401);
  assert.equal(inactive.reason, 'inactive');
  await unchanged();
  stage = 'required-field-missing';
  binding = await replaceBinding(binding, true);
  const missing = await post({ id: 'missing-' + spec.name, body: spec.missing }, 409);
  assert.equal(missing.reason, 'input_schema_violation');
  await unchanged();
  stage = 'next-good-event';
  const second = await verifyRun(spec.events[1], [first]);
  stage = 'reopen-first-after-reenable';
  const original = await http('/v1/executions/' + first);
  assert.equal(original.result_markdown, spec.events[0].output);
  assert.deepEqual(original.input?.body, spec.events[0].body);
  current.steps.push({ step: stage, actual: { execution_id: first, output: original.result_markdown, body: original.input.body } });
  current.final_execution_ids = [first, second];
  current.status = 'passed';
}

try {
  const browser = await chromium.launch();
  try {
    const session = await signIn(browser);
    for (const spec of cases) {
      try {
        await runCase(spec, session);
      } catch (error) {
        current.status = 'failed';
        current.diagnostic = { stage, kind: error.name, ...error.proof,
          source: error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0] };
      }
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  report.diagnostic = { stage, kind: error.name, ...error.proof };
} finally {
  report.status = !report.diagnostic && report.cases.length === cases.length
    && report.cases.every(row => row.status === 'passed') ? 'passed' : 'failed';
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report.cases.map(({name, status, diagnostic}) => ({name, status, diagnostic}))));
}
process.exitCode = report.status === 'passed' ? 0 : 1;
