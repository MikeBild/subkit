// QA-1: a public Execution API caller submits and replays a Unicode idempotency key of the
// documented maximum length (features/QA-1-unicode-idempotency-key/spec.md).
// Requests follow qa/exploratory/operator-idempotency-unicode/journey.mjs. Expected values are
// fixed by the spec before the run: OpenAPI maxLength 200 (AC-1), 200 with an execution id (AC-2),
// same id on replay (AC-3), 400 or 422 with a stable code and no stored execution (AC-4).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const JOURNEY = 'api-caller-keeps-unicode-idempotency-key-at-openapi-length-limit';
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Engine HTTP API', journey: JOURNEY, http: [], executions: [], attempts: [] };
let cookie, prefix, csrf;

async function api(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(30000),
    headers: { connection: 'close', ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  const url = new URL(path, base);
  report.http.push({ at: now(), method, path: url.pathname, query: url.search || undefined, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? response.headers.get('traceparent')?.split('-')[1] ?? null,
    code: result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' HTTP ' + status + ' ' + (result?.code ?? ''));
  return result;
}

// Keys are counted in Unicode code points. The 200-point key mixes BMP and astral characters,
// so it is 200 code points but 300 UTF-16 units and 600 UTF-8 bytes.
const points = value => Array.from(value).length;
const atLimit = 'é'.repeat(100) + '🚚'.repeat(100);
// The 201-point key starts with the full 200-point key: a truncating Engine would collide with it.
const beyondLimit = atLimit + '🚚';
assert.deepEqual([points(atLimit), atLimit.length, Buffer.byteLength(atLimit)], [200, 300, 600]);
assert.equal(points(beyondLimit), 201);

const row = { id: JOURNEY, status: 'inconclusive', contract: 'features/QA-1-unicode-idempotency-key/spec.md AC-1..AC-4; released /openapi.json',
  expected: 'OpenAPI documents idempotency_key as string maxLength 200; a 200-code-point key with astral characters is accepted with 200 and replays the same execution; a 201-code-point key is rejected with 400/422 and a stable code without storing an execution or blocking the 200-code-point key.',
  checks: {} };
report.attempts.push(row);
try {
  const local = await api('/v1/identity/local-session', { method: 'POST', headers: {
    'x-subkit-launch-secret': readFileSync(env.QA_LOCAL_LAUNCH, 'utf8').trim(),
  }, body: { device_id: randomUUID(), device_label: 'QA-1 idempotency key', owner: { name: 'QA Workspace Owner' } } });
  assert.equal(local.status, 200);
  cookie = local.response.headers.getSetCookie()[0].split(';')[0];
  prefix = '/cockpit/i/' + local.result.installation_id + '/api';
  csrf = (await ok(prefix + '/v1/cockpit/bootstrap', { session: true })).csrf_token;
  const owner = await ok(prefix + '/v1/identity/whoami', { session: true });
  const key = (await ok(prefix + '/v1/identity/api-keys', { session: true, method: 'POST',
    body: { name: 'QA-1 caller key', owner_kind: 'user', owner_id: owner.id } }, 201)).plaintext_key;
  assert.ok(key);
  // Independent reader for the second channel (executions list).
  const readerUser = await ok('/v1/identity/users', { key, method: 'POST', body: {
    email: 'qa1-reader@example.test', display_name: 'QA-1 independent reader', role: 'admin' } }, 201);
  const reader = (await ok('/v1/identity/api-keys', { key, method: 'POST', body: {
    owner_kind: 'user', owner_id: readerUser.id, name: 'QA-1 history reader' } }, 201)).plaintext_key;
  assert.notEqual((await ok('/v1/identity/whoami', { key: reader })).id, owner.id);

  // AC-1: the released OpenAPI contract.
  const doc = (await api('/openapi.json')).result;
  assert.ok(doc?.paths?.['/v1/executions']?.post, 'The released OpenAPI must describe POST /v1/executions');
  const resolve = node => node?.$ref?.startsWith('#/') ? node.$ref.slice(2).split('/').reduce((item, part) => item?.[part], doc) : node;
  const fields = [];
  (function walk(node, seen = new Set()) {
    const schema = resolve(node);
    if (!schema || typeof schema !== 'object' || seen.has(schema)) return;
    seen.add(schema);
    if (schema.properties?.idempotency_key) fields.push(resolve(schema.properties.idempotency_key));
    for (const value of Object.values(schema)) walk(value, seen);
  })(doc.paths['/v1/executions'].post.requestBody?.content?.['application/json']?.schema);
  row.checks.openapi = { openapi: doc.openapi, fields: fields.map(f => ({ type: f?.type, minLength: f?.minLength, maxLength: f?.maxLength })) };
  const contractOk = fields.length > 0 && fields.every(f => f?.type === 'string' && f?.maxLength === 200);

  // A published workflow the caller may run.
  const draft = await ok('/v1/workflows/drafts', { key, method: 'POST', body: { definition: {
    name: 'QA-1 Unicode key receipt', slug: 'qa1-unicode-key-receipt',
    input_schema: { type: 'object', required: ['marker'], properties: { marker: { type: 'string' } } },
    steps: [{ id: 'receipt', kind: 'transform', language: 'javascript',
      expression: 'return {result_markdown: "Key boundary receipt: " + input.input.marker};' }],
  } } }, 201);
  const workflowId = draft.workflow_id;
  const workflow = '/v1/workflows/' + workflowId;
  const bounds = await ok(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev', { key });
  const granted = await api(prefix + workflow + '/execution-authorities', { session: true, method: 'POST', body: {
    workflow_version_id: draft.version_id, execution_environment: 'dev', expected_manifest_digest: bounds.digest,
    ...bounds.suggested_bounds, max_runs: 6, activation: { expected_current_version_id: null },
  } });
  assert.ok([200, 201].includes(granted.status), 'Execution authority HTTP ' + granted.status);
  const authority = granted.result;
  assert.ok(authority?.id, 'An execution authority is required');
  const launch = (idempotency_key, marker) => api('/v1/executions', { key, method: 'POST', headers: { 'x-subkit-environment': 'dev' },
    body: { workflow_id: workflowId, input: { marker }, async: false, hold_writes: false,
      execution_authority_id: authority.id, idempotency_key } });
  const history = async () => (await ok('/v1/executions?workflow_id=' + workflowId + '&limit=50', { key: reader }))
    .items.map(item => ({ id: item.id, status: item.status }));

  const empty = await history();
  assert.deepEqual(empty, []);

  // AC-4 first: the rejected 201-point key, which must not store an execution.
  const invalid = await launch(beyondLimit, 'too long');
  const afterInvalid = await history();
  row.checks.overLimit = { points: points(beyondLimit), units: beyondLimit.length, status: invalid.status,
    code: invalid.result?.code ?? null, message: invalid.result?.message ?? null, history: afterInvalid };
  const overLimitOk = [400, 422].includes(invalid.status) && typeof invalid.result?.code === 'string' &&
    invalid.result.code.length > 0 && afterInvalid.length === 0;

  // AC-2: the 200-point key is accepted and not blocked by the rejected key.
  const positive = await launch(atLimit, 'control');
  const id = positive.result?.execution_id ?? null;
  if (id) report.executions.push(id);
  row.checks.atLimit = { points: points(atLimit), units: atLimit.length, bytes: Buffer.byteLength(atLimit),
    status: positive.status, executionId: id, replay: positive.result?.idempotent_replay ?? null, code: positive.result?.code ?? null };
  const atLimitOk = positive.status === 200 && typeof id === 'string' && positive.result?.idempotent_replay !== true;

  // AC-3: replaying the same request names the same execution.
  const replay = await launch(atLimit, 'control');
  const afterReplay = await history();
  row.checks.replay = { status: replay.status, executionId: replay.result?.execution_id ?? null,
    replay: replay.result?.idempotent_replay ?? null, code: replay.result?.code ?? null, history: afterReplay };
  const replayOk = atLimitOk && replay.status === 200 && replay.result?.execution_id === id &&
    afterReplay.length === 1 && afterReplay[0].id === id;
  if (id) row.checks.readback = { status: (await api('/v1/executions/' + id, { key: reader })).status };

  row.checks.verdicts = { 'AC-1': contractOk, 'AC-2': atLimitOk, 'AC-3': replayOk, 'AC-4': overLimitOk };
  row.status = contractOk && atLimitOk && replayOk && overLimitOk ? 'passed' : 'failed';
} catch (error) {
  row.error = String(error.message).slice(0, 500);
  row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
} finally {
  report.finished = now();
  report.verdict_before_log_check = row.status;
  writeFileSync(env.QA_RESULTS + '/attempt.json', JSON.stringify(report, null, 2) + '\n');
}
