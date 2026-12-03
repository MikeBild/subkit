import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const started = performance.now();
const report = { release: PIN.tag, persona: 'Synthetic data integration analyst with workspace administrator approval permissions',
  image: env.SUBKIT_IMAGE, engine_binary_sha256: env.QA_ENGINE_BINARY_SHA,
  cli_binary_sha256: env.QA_CLI_SHA, image_config: env.QA_ENGINE_ID, machine_sha256: env.QA_MACHINE_SHA, cases: [] };
let key;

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
async function receiver() {
  const res = await fetch(env.QA_RECEIVER, { signal: AbortSignal.timeout(5000) });
  assert.equal(res.status, 200);
  return res.json();
}
async function signIn(browser) {
  const page = await browser.newPage({ locale: 'en-US' });
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const bootstrap = ensure(await call('/v1/cockpit/bootstrap', { state: { page } }), 200, 'Cockpit bootstrap');
  return { page, csrf: bootstrap.csrf_token };
}
const base_id = 'appAnalyst01';
const table = 'tblCurated';
const record_id = 'recCuratedOne';
const fields = { Status: 'Done' };
const spreadsheet = 'sheet-analyst-01';
const specs = [
  { family: 'airtable', recipe: 'list-tables', goal: 'Identify the curated table and its fields within the selected base',
    input: { base_id }, path: '/meta/bases/appAnalyst01/tables', method: 'GET', receiver_path: '/v0/meta/bases/appAnalyst01/tables' },
  { family: 'airtable', recipe: 'list-records', goal: 'Follow the cursor and return both records from the selected table',
    input: { base_id, table }, path: '/appAnalyst01/tblCurated', method: 'GET', receiver_path: '/v0/appAnalyst01/tblCurated', paged: true },
  { family: 'airtable', recipe: 'update-record', goal: 'Update only the selected record status and preserve its Owner and adjacent records',
    input: { base_id, table, record_id, fields }, path: '/appAnalyst01/tblCurated/recCuratedOne', method: 'PATCH',
    receiver_path: '/v0/appAnalyst01/tblCurated/recCuratedOne', body: { fields }, writes: true },
  { family: 'google-sheets', recipe: null, name: 'select-sheet', goal: 'Identify the Orders sheet and distinguish it from Audit',
    input: {}, path: '/spreadsheets/sheet-analyst-01', method: 'GET', receiver_path: '/v4/spreadsheets/sheet-analyst-01' },
  { family: 'google-sheets', recipe: null, name: 'append-to-orders-range',
    goal: 'Append one row to Orders!A:B while preserving existing rows and the Audit sheet',
    input: {}, path: '/spreadsheets/sheet-analyst-01/values/Orders!A:B:append',
    method: 'POST', receiver_path: '/v4/spreadsheets/sheet-analyst-01/values/Orders!A:B:append',
    query: { valueInputOption: 'RAW' }, body: { values: [['o-02', 'Done']] }, writes: true },
];

function verifyEffect(spec, before, after, output) {
  const calls = after.calls.slice(before.calls.length);
  assert.equal(calls.length, spec.paged ? 2 : 1);
  assert.ok(calls.every(c => c.method === spec.method && c.path === spec.receiver_path));
  if (spec.paged) {
    assert.deepEqual(calls.map(c => c.offset), [null, 'page-2']);
    for (const id of ['recCuratedOne', 'recCuratedTwo']) assert.ok(JSON.stringify(output).includes(id));
  }
  if (spec.recipe === 'list-tables') {
    for (const field of ['tblCurated', 'Status', 'Owner']) assert.ok(JSON.stringify(output).includes(field));
  }
  if (spec.name === 'select-sheet') assert.ok(JSON.stringify(output).includes('Orders'));
  const expected = structuredClone(before);
  if (spec.recipe === 'update-record') expected.records[0].fields.Status = 'Done';
  if (spec.name === 'append-to-orders-range') expected.sheets[spreadsheet].Orders.push(['o-02', 'Done']);
  for (const resource of ['records', 'neighbor', 'sheets']) assert.deepEqual(after[resource], expected[resource]);
}
function control(spec, original, connectorId, slug) {
  const step = { kind: 'request', id: 'request', method: spec.method, connector_id: connectorId, path: spec.path,
    ...(spec.body ? { headers: { 'Content-Type': 'application/json' }, body: spec.body } : {}),
    ...(spec.query ? { query: spec.query } : {}) };
  if (original && spec.paged) {
    step.pagination = original.steps[0].pagination;
    step.query = original.steps[0].query;
  }
  return { name: slug, slug, steps: [step] };
}

async function exercise(spec, original, connectorId, state, variant) {
  const slug = 'qa-' + spec.family + '-' + (spec.recipe ?? spec.name) + '-' + variant;
  const input = variant === 'released-recipe' ? spec.input : {};
  const row = { goal: spec.goal, variant, recipe: spec.recipe, family: spec.family, input: spec.input,
    expected_request: { method: spec.method, path: spec.receiver_path, ...(spec.body ? { body: spec.body } : {}) },
    fixture_before: await receiver(),
    ...(original ? { released_workflow_sha256: createHash('sha256').update(JSON.stringify(original)).digest('hex') } : {}) };
  report.cases.push(row);
  const definition = variant === 'released-recipe' ? { ...original, slug } : control(spec, original, connectorId, slug);
  let stage = 'save';
  try {
    const draft = ensure(await call('/v1/workflows/drafts', { method: 'POST', body: { definition } }), 201, stage);
    const path = '/v1/workflows/' + draft.workflow_id;
    row.source = { workflow_id: draft.workflow_id, version_id: draft.version_id, connector_id: connectorId };
    stage = 'preview';
    const preview = ensure(await call(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev'), 200, stage);
    row.approval = { eligible_for_repeated_runs: preview.eligible_for_repeated_runs, issues: preview.manifest?.issues };
    const approval = { workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest, execution_environment: 'dev' };
    let authority;
    stage = 'approval';
    const activation = spec.writes ? await call(path + '/execution-authorities', { state, method: 'POST', body: {
      ...approval, valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
      max_runs: 1, activation: { expected_current_version_id: null },
    } }) : await call(path + '/activate-draft', { state, method: 'POST', body: { ...approval, expected_current_version_id: null } });
    row.approval.status = activation.status;
    row.approval.code = activation.data?.code;
    if (activation.status !== (spec.writes ? 201 : 200)) {
      row.status = 'approval-blocked';
      return;
    }
    if (spec.writes) authority = activation.data.id;
    stage = 'execution';
    const runBody = { source: 'saved', workflow_id: draft.workflow_id, input, idempotency_key: slug,
      ...(authority ? { execution_authority_id: authority } : {}) };
    const res = await call('/v1/executions', { method: 'POST', body: runBody });
    row.execution = { http: res.status, id: res.data?.execution_id, status: res.data?.status, code: res.data?.code };
    if (res.status !== 200 || !row.execution.id) {
      row.status = 'execution-admission-blocked';
      return;
    }
    const execPath = '/v1/executions/' + row.execution.id;
    let execution = res.data;
    for (let attempt = 0; ['queued', 'pending', 'running'].includes(execution.status) && attempt < 20; attempt++) {
      await pause(300);
      execution = ensure(await call(execPath), 200, 'execution status');
    }
    row.execution.status = execution.status;
    const stepResult = ensure(await call(execPath + '/steps'), 200, 'execution steps');
    row.execution.steps = (Array.isArray(stepResult) ? stepResult : stepResult.items ?? []).map(s => ({
      step: s.step_key, status: s.status, error: s.error?.code, detail: String(s.error?.message ?? s.error?.detail ?? '').slice(0, 500),
    }));
    row.fixture_after = await receiver();
    if (execution.status === 'succeeded' && row.fixture_after.calls.length > row.fixture_before.calls.length) {
      verifyEffect(spec, row.fixture_before, row.fixture_after, execution.output);
      row.status = 'provider-effect-verified';
    } else {
      assert.deepEqual(row.fixture_after, row.fixture_before);
      const proof = JSON.stringify([row.execution, execution.error]);
      row.status = /egress|private_ip/i.test(proof) ? 'egress-blocked' : 'execution-failed-before-provider-proof';
    }
    if (spec.paged && variant === 'fixed-target-control') {
      const replay = await call('/v1/executions', { method: 'POST', body: runBody });
      row.repeat = { http: replay.status, same_execution_id: replay.data?.execution_id === row.execution.id,
        idempotent_replay: replay.data?.idempotent_replay ?? null };
      assert.equal(replay.status, 200);
      assert.equal(row.repeat.same_execution_id, true);
      assert.equal(row.repeat.idempotent_replay, true);
      assert.deepEqual(await receiver(), row.fixture_after);
    }
  } catch (error) {
    row.status = 'harness-failed';
    row.failure = { stage, message: String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]') };
  } finally {
    row.fixture_after ??= await receiver();
    row.receiver_requests = row.fixture_after.calls.length - row.fixture_before.calls.length;
    if (row.status.endsWith('blocked')) assert.deepEqual(row.fixture_after, row.fixture_before);
  }
  return row.status;
}

try {
  assert.equal(ensure(await call('/health'), 200, 'health').version, PIN.version);
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'analyst@subkit-qa.example',
    tenant_name: 'Tabular recipe QA', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic data integration analyst',
  } }), 201, 'user key').plaintext_key;
  const sheetRecipes = ensure(await call('/v1/connector-templates/google-sheets/recipes'), 200, 'Sheets recipe index');
  report.google_sheets_recipe_slugs = sheetRecipes.recipes.map(x => x.slug);
  assert.deepEqual(report.google_sheets_recipe_slugs, []);
  const connectors = {};
  for (const [slug, suffix] of [['airtable', '/v0'], ['google-sheets', '/v4']]) {
    const endpoint = 'http://fixture:8081' + suffix;
    const saved = ensure(await call('/v1/connectors', { method: 'POST', body: {
      name: 'Synthetic ' + slug, slug, driver: 'http', auth_type: 'none', base_url: endpoint,
      environment: 'dev', template_slug: slug,
    } }), 201, 'fixture connector ' + slug);
    assert.equal(saved.base_url, endpoint);
    connectors[slug] = saved.id;
  }
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE });
  try {
    const state = await signIn(browser);
    for (const spec of specs) {
      const connectorId = connectors[spec.family];
      const original = spec.recipe ? ensure(await call('/v1/connector-templates/' + spec.family + '/recipes/' + spec.recipe), 200, 'template recipe').workflow : null;
      if (original) {
        assert.equal(original.steps.length, 1);
        assert.equal(original.steps[0].method, spec.method);
        assert.ok(original.steps[0].url.startsWith('${connector.' + spec.family + '.base_url}/'));
        await exercise(spec, original, connectorId, state, 'released-recipe');
      }
      await exercise(spec, original, connectorId, state, original ? 'fixed-target-control' : 'manual-provider-api-control');
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  report.failure = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]');
}
report.process_seconds = (performance.now() - started) / 1000;
writeFileSync(env.QA_RESULTS + '/observations.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ failure: report.failure, cases: report.cases.map(r => [r.family, r.recipe, r.variant, r.status, r.receiver_requests]) }));
if (report.failure || report.cases.some(r => r.status === 'harness-failed')) process.exitCode = 1;
