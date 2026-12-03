import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';

const base = process.env.QA_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: PIN.version, steps: [] };
let stage = 'sign-in';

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


const slug = 'qa-invoice-policy';
const definition = {
  name: 'Invoice policy QA', slug,
  input_schema: { type: 'object', required: ['amount'], properties: { amount: { type: 'integer' } } },
  steps: [{ id: 'classify', kind: 'transform', language: 'javascript',
    expression: "return { result_markdown: input.input.amount >= 100 ? 'finance-review' : 'standard' };" }],
};
const revision = { ...definition, steps: [
  { ...definition.steps[0], expression: definition.steps[0].expression.replace('>= 100', '>= 200') },
] };
const input = { amount: 150 };

function cliHistory(id) {
  return JSON.parse(execFileSync(process.env.SUBKIT_CLI, ['workflows', 'history', id, '--json'], {
    encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOME: process.env.QA_RUNTIME + '/home',
      SUBKIT_ENGINE_URL: base, NO_COLOR: '1', NO_UPDATE_CHECK: '1' },
  }));
}

async function exercise(session) {
  const {page} = session;
  stage = 'draft-and-approve-v1';
  const v1 = await http('/v1/workflows/drafts', { method: 'POST', status: 201, body: { definition } });
  const path = '/v1/workflows/' + v1.workflow_id;
  async function approve(draft, previous) {
    const preview = await http(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
    await http(path + '/activate-draft', { ...session, method: 'POST', body: {
      workflow_version_id: draft.version_id, expected_current_version_id: previous,
      expected_manifest_digest: preview.digest, execution_environment: 'dev',
    } });
    assert.equal((await http(path)).current_version_id, draft.version_id);
  }
  async function execute(label, version, expected) {
    const run = await http('/v1/executions', { method: 'POST', body: {
      source: 'saved', workflow_id: v1.workflow_id, input, idempotency_key: label,
    } });
    const reopened = await http('/v1/executions/' + run.execution_id);
    report.steps.push({ step: label, expected: { version_id: version, output: expected },
      actual: { id: run.execution_id, status: reopened.status, version_id: reopened.workflow_version_id,
        output: reopened.result_markdown, error: reopened.error?.code } });
    assert.equal(run.status, 'succeeded');
    assert.equal(reopened.workflow_version_id, version);
    assert.equal(reopened.result_markdown, expected);
    return run.execution_id;
  }
  await approve(v1, null);
  const first = await execute('v1-run', v1.version_id, 'finance-review');

  stage = 'edit-v2-and-reject-stale-editor';
  const draftPath = path + '/draft';
  const saveBody = { definition: revision, expected_current_version_id: v1.version_id, expected_draft_version_id: null };
  const v2 = await http(draftPath, { method: 'PUT', body: saveBody });
  assert.equal(v2.version, 2);
  assert.equal((await http(path)).current_version_id, v1.version_id);
  const stale = await http(draftPath, { method: 'PUT', status: 409, body: { ...saveBody, definition } });
  const pending = await http(draftPath);
  assert.equal(pending.version_id, v2.version_id);
  assert.equal(pending.digest, v2.digest);
  report.steps.push({ step: stage, expected: '409 and saved v2 draft retained',
    actual: { status: 409, code: stale.code, draft_id: pending.version_id, digest: pending.digest } });

  stage = 'approve-and-run-v2';
  await approve(v2, v1.version_id);
  const second = await execute('v2-run', v2.version_id, 'standard');

  stage = 'independent-version-diff';
  const history = (await http(path + '/history')).items;
  const cli = cliHistory(v1.workflow_id);
  assert.deepEqual(history.map(row => row.id), [v2.version_id, v1.version_id]);
  assert.deepEqual(cli.map(row => row.id), history.map(row => row.id));
  const [newer, older] = history;
  const before = older.dag.steps[0].expression;
  const after = newer.dag.steps[0].expression;
  assert.equal(before, definition.steps[0].expression);
  assert.equal(after, revision.steps[0].expression);
  assert.deepEqual({ ...newer.dag, steps: older.dag.steps }, older.dag);
  report.steps.push({ step: stage, expected: 'Only classify threshold changes from 100 to 200',
    actual: { before, after, versions: history.map(({id, version, checksum}) => ({id, version, checksum})) } });
  writeFileSync(evidence + '/versions.diff', '--- v1/classify\n+++ v2/classify\n-' + before + '\n+' + after + '\n');

  stage = 'cockpit-history-and-cancel';
  await page.goto(base + '/cockpit/workflows/' + v1.workflow_id);
  const versions = page.getByTestId('workflow-versions');
  const build = page.getByTestId('workflow-section-build-toggle');
  const skip = page.getByTestId('setup-skip');
  await skip.or(build).first().waitFor();
  if (await skip.isVisible()) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
    await page.goto(base + '/cockpit/workflows/' + v1.workflow_id);
  }
  await build.waitFor();
  if ((await build.getAttribute('aria-expanded')) !== 'true') await build.click();
  const toggle = page.getByTestId('workflow-versions-toggle');
  await toggle.waitFor();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await versions.getByText('v1', { exact: true }).filter({ visible: true }).first().click();
  await page.getByTestId('workflow-version-restore').waitFor();
  await page.screenshot({ path: evidence + '/cockpit-v1.png', mask: [page.locator('input,textarea')] });
  await page.getByTestId('workflow-version-sheet-close').click();
  assert.deepEqual((await http(path + '/history')).items.map(row => row.id), history.map(row => row.id));
  assert.equal((await http(path)).current_version_id, v2.version_id);
  report.steps.push({ step: stage, expected: 'Closing the version panel keeps v2 current and history intact',
    actual: { current_version_id: v2.version_id, versions: [2, 1] } });

  stage = 'restore-v1-from-cockpit';
  await versions.getByText('v1', { exact: true }).filter({ visible: true }).first().click();
  const [restored] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === path + '/restore/1'),
    page.getByTestId('workflow-version-restore').click(),
  ]);
  assert.equal(restored.status(), 200);
  const active = await http(path);
  assert.equal(active.current_version, 3);
  stage = 'reopen-preserved-history';
  const final = (await http(path + '/history')).items;
  assert.deepEqual(final.map(row => row.version), [3, 2, 1]);
  assert.deepEqual(final.slice(1), history);
  assert.deepEqual(final[0].dag, final[2].dag);
  assert.equal(final[0].note, 'restored from v1');
  assert.deepEqual(cliHistory(v1.workflow_id).map(row => row.id), final.map(row => row.id));
  report.steps.push({ step: stage, expected: 'v1 content becomes v3 and v1 and v2 remain',
    actual: { current_version_id: active.current_version_id,
      versions: final.map(({id, version, note, checksum}) => ({id, version, note, checksum})) } });
  await versions.getByText('v3', { exact: true }).filter({ visible: true }).first().waitFor();
  await page.screenshot({ path: evidence + '/cockpit-restored-history.png', mask: [page.locator('input,textarea')] });
  stage = 'run-restored-v3';
  await execute('restored-run', active.current_version_id, 'finance-review');
  assert.equal((await http('/v1/executions/' + first)).result_markdown, 'finance-review');
  assert.equal((await http('/v1/executions/' + second)).result_markdown, 'standard');
}

try {
  const browser = await chromium.launch();
  try {
    await exercise(await signIn(browser));
  } finally {
    await browser.close();
  }
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.diagnostic = { stage, kind: error.name, ...error.proof,
    source: error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0] };
  if (['string', 'number', 'boolean'].includes(typeof error.actual)) report.diagnostic.actual = error.actual;
  if (['string', 'number', 'boolean'].includes(typeof error.expected)) report.diagnostic.expected = error.expected;
} finally {
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, diagnostic: report.diagnostic }));
}
process.exitCode = report.status === 'passed' ? 0 : 1;
