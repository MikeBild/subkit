import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {spawn, execFileSync} from 'node:child_process';

const base = process.env.QA_BASE;
const output = process.env.QA_REUSE_OUTPUT;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(process.env.QA_REUSE_POSTGRES, /^subkit-reusable-orders-[a-z0-9]+-postgres-1$/);
const record = (event, details) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...details}) + '\n');
let failures = 0;
function goal(id, expected, actual, pass) {
  record('goal', {id, expected, actual, status: pass ? 'passed' : 'failed'});
  if (!pass) failures++;
}
const orderNames = ['north-101', 'south-202', 'north-103', 'north-104', 'north-105'];
let writes = 0;
const upstream = [];
const orderStore = createServer(async (req, res) => {
  const respond = (status, body) => {
    res.writeHead(status, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(body));
  };
  if (req.url === '/recipe-issues' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let payload = null;
    try { payload = JSON.parse(raw); } catch {}
    const valid = payload?.title === 'Synthetic issue' && payload?.body === 'Synthetic details';
    const result = {bytes: Buffer.byteLength(raw), payload, status: valid ? 201 : 422};
    upstream.push(result);
    return respond(result.status, valid ? {number: 42} : {code: 'title_and_body_missing'});
  }
  if (req.url === '/status') return respond(200, {ok: true});
  const order = req.url?.split('/').at(-1);
  if (!orderNames.includes(order)) return respond(404, {code: 'missing_order'});
  const file = 'order-' + order + '.json';
  if (req.method === 'GET') {
    try { return respond(200, JSON.parse(readFileSync(file, 'utf8'))); }
    catch { return respond(404, {code: 'missing_order'}); }
  }
  if (req.method !== 'POST') return respond(405, {code: 'unsupported'});
  try {
    let bytes = '';
    for await (const chunk of req) {
      bytes += chunk;
      if (bytes.length > 1024) return respond(413, {code: 'too_large'});
    }
    const value = JSON.parse(bytes);
    writeFileSync(file, JSON.stringify(value), {flag: 'wx'});
    writes++;
    record('store-write', {order, value, writes});
    respond(201, value);
  } catch { respond(409, {code: 'order_not_written'}); }
});
await new Promise(resolve => orderStore.listen(0, '127.0.0.1', resolve));
const store = 'http://127.0.0.1:' + orderStore.address().port;
let admin;
let browser;
const redact = msg => String(msg).replaceAll(/[a-f0-9-]{36}/g, ':id').replaceAll(/127\.0\.0\.1:\d+/g, 'loopback');
async function api(method, path, payload, status) {
  const resp = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: {'content-type': 'application/json', ...(admin && {authorization: 'Bearer ' + admin})},
    ...(payload !== undefined && {body: JSON.stringify(payload)}),
  });
  const body = await resp.json().catch(() => ({}));
  record('http', {method, route: redact(path), status: resp.status, code: body.code});
  if (status !== undefined) assert.equal(resp.status, status, redact(path) + ' ' + body.code);
  return {status: resp.status, body};
}
async function cli(args, label) {
  const outcome = await new Promise((resolve, reject) => {
    const command = spawn(process.env.QA_REUSE_CLI, args, {
      env: {PATH: process.env.PATH, HOME: process.cwd() + '/home',
        SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: admin}, timeout: 40000,
    });
    let stdout = '', stderr = '';
    command.stdout.on('data', data => stdout += data);
    command.stderr.on('data', data => stderr += data);
    command.on('error', reject);
    command.on('close', exit => resolve({exit, stdout, stderr}));
  });
  let value;
  try { value = JSON.parse(outcome.stdout); } catch { value = {}; }
  record('cli', {label, exit: outcome.exit, status: value.status, execution: value.execution_id,
    diagnostic: redact(outcome.stderr).trim().slice(0, 600)});
  return {exit: outcome.exit, value};
}
async function save(definition, id) {
  const file = definition.slug + '.json';
  writeFileSync(file, JSON.stringify(definition));
  const command = id ? ['update', id] : ['create'];
  const result = await cli(['workflows', ...command, '--file', file, '--skip-checks'], command[0] + ' ' + definition.slug);
  assert.equal(result.exit, 0);
  return (await api('GET', '/v1/workflows/' + (id ?? result.value.id), undefined, 200)).body;
}
const orderSchema = min => ({type: 'object', required: ['order', 'qty'],
  properties: {order: {enum: orderNames}, qty: {type: 'integer', minimum: min}},
});
const child = revision => ({
  name: 'Reusable order normalizer', slug: 'reusable-order-normalizer', input_schema: orderSchema(1),
  steps: [{id: 'normalize', kind: 'transform', language: 'javascript',
    expression: "return { order: input.input.order, units: input.input.qty * 2, revision: " + revision + " };"}],
  output_transform: '$scope.normalize.data',
});
async function readStore(name) {
  const receipt = await fetch(store + '/orders/' + name, {headers: {connection: 'close'}});
  return {status: receipt.status, value: await receipt.json()};
}
function sql(query) {
  return JSON.parse(execFileSync('docker', ['exec', '-i', process.env.QA_REUSE_POSTGRES,
    'psql', '-X', '-qAt', '-U', 'subkit', '-d', 'subkit', '-v', 'ON_ERROR_STOP=1'],
  {input: 'BEGIN READ ONLY;\n' + query + '\nROLLBACK;', encoding: 'utf8'}).trim());
}
async function approval(page, csrf, workflow, expectedChild) {
  const path = '/v1/workflows/' + workflow.id;
  const preview = (await api('GET', path + '/versions/' + workflow.current_version_id +
    '/authority-preview?environment=dev', undefined, 200)).body;
  record('review', {workflow: workflow.slug, version: workflow.current_version_id,
    calls: preview.manifest.calls?.map(call => ({
      step_id: call.step_id, workflow_id: call.workflow_id, workflow_version_id: call.workflow_version_id,
    })), issues: preview.manifest.issues?.map(issue => issue.code)});
  if (expectedChild) assert.ok(preview.manifest.calls?.some(
    call => call.workflow_version_id === expectedChild));
  const response = await page.evaluate(async ({path, csrf, data}) => {
    const response = await fetch(path, {method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-subkit-csrf': csrf}, body: JSON.stringify(data)});
    const body = await response.json();
    return {status: response.status, id: body.id, code: body.code};
  }, {path: path + '/execution-authorities', csrf, data: {
    workflow_version_id: workflow.current_version_id, execution_environment: 'dev',
    expected_manifest_digest: preview.digest, valid_from: preview.suggested_bounds.valid_from,
    valid_until: new Date(Date.now() + 1800000).toISOString(), max_runs: 10, start_run: false,
  }});
  record('approval', {workflow: workflow.slug, ...response});
  assert.equal(response.status, 201);
  assert.match(response.id, /^[a-f0-9-]{36}$/);
  return response.id;
}
async function execute(workflow, order, qty, authority) {
  const response = await fetch(base + '/v1/executions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: {authorization: 'Bearer ' + admin, 'content-type': 'application/json', 'x-subkit-environment': 'dev'},
    body: JSON.stringify({source: 'saved', workflow_id: workflow.id, execution_authority_id: authority, input: {order, qty}}),
  });
  const data = await response.json();
  const result = {http: response.status, status: data.status, code: data.code ?? data.error?.code,
    execution_id: data.execution_id, hold_writes: data.hold_writes,
    steps: data.steps?.map(step => ({key: step.step_key, status: step.status, code: step.error?.code}))};
  record('saved-execution', {workflow: workflow.slug, order, qty, ...result});
  return result;
}
function executions(...definitions) {
  const ids = definitions.map(item => {
    assert.match(item.id, /^[a-f0-9-]{36}$/);
    return "'" + item.id + "'";
  }).join(',');
  return sql(`SELECT coalesce(jsonb_agg(t),'[]') FROM
    (SELECT id, workflow_id, workflow_version_id, parent_execution_id, request_source,
     execution_authority_id, status FROM executions WHERE workflow_id IN (${ids})
     AND source_kind='saved' ORDER BY created_at) t;`);
}
try {
  const boot = (await api('POST', '/v1/bootstrap/complete', {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'reusable-orders@subkit-qa.example',
    tenant_name: 'Synthetic order teams', llm_provider: 'mock', llm_api_key: 'mock',
  }, 200)).body;
  admin = boot.api_key;
  admin = (await api('POST', '/v1/identity/api-keys', {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic order operator',
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).body.plaintext_key;
  await api('PUT', '/v1/settings/egress.mode', {value: 'permissive'}, 200);
  const connector = (await api('POST', '/v1/connectors', {
    name: 'Local order receipt store', slug: 'order-store', driver: 'http',
    environment: 'dev', base_url: store, auth_type: 'none',
  }, 201)).body;
  const c1 = await save(child(1));
  function parent(team) {
    return {name: team + ' order processing', slug: team + '-orders', input_schema: orderSchema(0),
      steps: [
        {id: 'normalize', kind: 'call', workflow_slug: c1.slug,
          input: {order: '${input.order}', qty: '${input.qty}'}},
        {id: 'persist', kind: 'request', connector_id: connector.id, method: 'POST',
          depends_on: ['normalize'], path: '/orders/${scope.normalize.data.output.order}',
          body: {team, order: '${scope.normalize.data.output.order}',
            units: '${scope.normalize.data.output.units}', revision: '${scope.normalize.data.output.revision}'},
          boundary: {variables: {'scope.normalize.data.output.order': {enum: orderNames}},
            max_body_bytes: 256, max_calls: 1}},
      ]};
  }
  const north = await save(parent('north'));
  const south = await save(parent('south'));
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const page = await browser.newPage();
  await page.goto(base, {waitUntil: 'domcontentloaded'});
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(admin);
  await field.locator('xpath=ancestor::form').locator('button[type="submit"]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const session = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    return {status: response.status, csrf: (await response.json()).csrf_token};
  });
  assert.equal(session.status, 200);
  assert.ok(session.csrf);
  await approval(page, session.csrf, c1);
  const n = await approval(page, session.csrf, north, c1.current_version_id);
  const s = await approval(page, session.csrf, south, c1.current_version_id);
  assert.equal(writes, 0);
  const nRun = await execute(north, 'north-101', 3, n);
  const sRun = await execute(south, 'south-202', 7, s);
  const nRead = await readStore('north-101');
  const sRead = await readStore('south-202');
  const initial = executions(c1, north, south);
  record('execution-audit', {phase: 'initial', rows: initial});
  const matching = [nRun, sRun].every(run => initial.some(row =>
    row.workflow_version_id === c1.current_version_id && row.parent_execution_id === run.execution_id &&
    row.status === 'succeeded' && row.request_source === 'tool-chain'));
  const expected = (team, order, units, revision) => ({status: 200, value: {team, order, units, revision}});
  const equals = isDeepStrictEqual;
  goal('reusable-orders-two-team-persistence', 'Both team parents reuse the approved same child version and persist distinct normalized orders',
    {nRun, sRun, nRead, sRead, child_version_matches: matching},
    matching && equals(nRead, expected('north', 'north-101', 6, 1)) &&
      equals(sRead, expected('south', 'south-202', 14, 1)));
  const invalid = await execute(north, 'north-103', 0, n);
  const refusedOrder = await readStore('north-103');
  const corrected = await execute(north, 'north-103', 5, n);
  const correctedOrder = await readStore('north-103');
  goal('reusable-orders-correct-child-input', 'Child rejects invalid quantity before persistence; corrected quantity produces the order',
    {invalid, refusedOrder, corrected, correctedOrder},
    (invalid.http >= 400 || invalid.status === 'failed') && refusedOrder.status === 404 &&
      corrected.status === 'succeeded' && equals(correctedOrder, expected('north', 'north-103', 10, 1)));
  const c2 = await save(child(2), c1.id);
  assert.notEqual(c1.current_version_id, c2.current_version_id);
  const stale = await execute(north, 'north-104', 2, n);
  const staleOrder = await readStore('north-104');
  const afterStale = executions(c1, north, south);
  const newChildRanBeforeApproval = afterStale.some(row => row.workflow_version_id === c2.current_version_id);
  const reopened = await approval(page, session.csrf, north, c2.current_version_id);
  const current = await execute(north, 'north-104', 2, reopened);
  const currentOrder = await readStore('north-104');
  const finalRows = executions(c1, north, south);
  record('execution-audit', {phase: 'reapproved', rows: finalRows});
  goal('reusable-orders-child-revision-review', 'The active child revision is refused under the old approval, then runs after the parent is reviewed again',
    {stale, staleOrder, newChildRanBeforeApproval, current, currentOrder},
    (stale.http >= 400 || stale.status === 'failed') && staleOrder.status === 404 &&
      !newChildRanBeforeApproval && current.status === 'succeeded' &&
      finalRows.some(row => row.workflow_version_id === c2.current_version_id && row.parent_execution_id === current.execution_id) &&
      equals(currentOrder, expected('north', 'north-104', 4, 2)));
  await api('PATCH', '/v1/workflows/' + c2.id + '/metadata', {lifecycle: 'archived'}, 200);
  const archived = await execute(north, 'north-105', 4, reopened);
  const archivedOrder = await readStore('north-105');
  const archivedPreview = (await api('GET', '/v1/workflows/' + north.id + '/versions/' +
    north.current_version_id + '/authority-preview?environment=dev', undefined, 200)).body;
  const issues = archivedPreview.manifest.issues?.map(issue => issue.code) ?? [];
  const diagnosis = await api('GET', '/v1/workflows/' + north.id + '/diagnosis');
  const diagnosisText = JSON.stringify(diagnosis.body);
  record('archive-diagnosis', {http: diagnosis.status, codes: [
    'child_unavailable', 'unbound_workflow_call',
  ].filter(code => diagnosisText.includes(code))});
  goal('reusable-orders-archived-child-refusal', 'Archived child cannot produce another order and the authority preview refuses the unbound call',
    {archived, archivedOrder, issues}, (archived.http >= 400 || archived.status === 'failed') &&
      archivedOrder.status === 404 && issues.includes('unbound_workflow_call'));
  const recipeSlug = 'delegated-triage-via-call';
  const released = await cli(['connector-templates', 'recipe', 'github', recipeSlug, '--json'],
    'read shipped GitHub call recipe');
  assert.equal(released.exit, 0);
  assert.equal(released.value.slug, recipeSlug);
  const source = released.value.workflow;
  const sourceOpen = source.steps.find(step => step.id === 'open');
  const sourceCall = source.steps.find(step => step.id === 'triage');
  const expectedBody = {title: '${input.title}', body: '${input.body}'};
  const triage = await save({name: 'Local triage fixture', slug: 'triage-issue', steps: [
    {id: 'triage', kind: 'transform', language: 'javascript', expression: 'return { ok: true };'},
  ]});
  async function recipeRun(slug, corrected) {
    const {url, ...recipeOpen} = sourceOpen;
    const definition = {...source, name: slug, slug, steps: [
      {...recipeOpen, connector_id: connector.id, path: '/recipe-issues',
        boundary: {variables: {}, max_body_bytes: 256, max_calls: 1},
        ...(corrected && {body: expectedBody})},
      sourceCall,
    ]};
    if (corrected) delete definition.steps[0].json_body;
    const workflow = await save(definition);
    await approval(page, session.csrf, workflow, triage.current_version_id);
    const savedOpen = workflow.definition.steps.find(step => step.id === 'open');
    const result = await cli(['workflows', 'run', workflow.id, '--environment', 'dev',
      '--input', JSON.stringify({owner: 'synthetic', repo: 'orders', title: 'Synthetic issue', body: 'Synthetic details'})],
      'run local recipe ' + slug);
    const receipt = {exit: result.exit, status: result.value.status, hold_writes: result.value.hold_writes,
      code: result.value.error?.code, saved_body: savedOpen.body ?? null,
      upstream: upstream.at(-1), invocation_count: upstream.length};
    record('recipe-run', {slug, ...receipt});
    return receipt;
  }
  const original = await recipeRun('recipe-original-body', false);
  const correctedRecipe = await recipeRun('recipe-supported-body', true);
  goal('reusable-orders-published-recipe-preserves-request-body',
    'Copying the published call recipe with a local replacement for the upstream address preserves its title and body',
    {recipe: recipeSlug, published_body: sourceOpen.body ?? null,
      published_json_body: sourceOpen.json_body ?? null, expected_body: expectedBody,
      original, corrected: correctedRecipe},
    original.status === 'succeeded' && original.hold_writes === false && original.upstream?.status === 201);

} catch (error) {
  record('interrupted', {reason: redact(error.message)});
  throw error;
} finally {
  await browser?.close();
  orderStore.close();
}
if (failures) process.exitCode = 1;
