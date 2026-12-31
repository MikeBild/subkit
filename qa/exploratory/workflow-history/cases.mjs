import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { PIN } from '../../release-pin.mjs';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const started = performance.now();
const report = { release: env.QA_RELEASE_TAG ?? PIN.tag, persona: 'Synthetic Cockpit workflow-history operator with workspace administrator approvals',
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
async function signIn(browser) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1720, height: 1000 } });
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
const out = env.QA_RESULTS;
const reportFile = out + '/observations.json';
const persist = () => writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
const get = async path => ensure(await call(path), 200, path);
const items = list => Array.isArray(list) ? list : list.items;
const nameA = 'History Alpha';
const nameB = 'History Bravo';
const failMarker = 'HISTORY_FIXTURE_FAILURE';
const resultMarker = 'HISTORY_ALPHA_OLDER';
const runs = {};
const consoleErrors = [];
let caseFailed = false;

async function makeWorkflow(name, slug, state) {
  const definition = {
    name, slug, input_schema: { type: 'object', required: ['marker'], properties: {
      marker: { type: 'string' }, fail: { type: 'boolean' },
    } },
    steps: [
      { kind: 'transform', id: 'known-output', language: 'javascript',
        expression: 'return { result_markdown: "## Curated history result\\n" + input.input.marker, marker: input.input.marker };' },
      { kind: 'transform', id: 'controlled-failure', language: 'javascript',
        expression: 'if (input.input.fail) throw new Error("HISTORY_FIXTURE_FAILURE"); return input.scope["known-output"].data;' },
    ],
  };
  const draft = ensure(await call('/v1/workflows/drafts', { method: 'POST', body: { definition } }), 201, 'save inert draft');
  const path = '/v1/workflows/' + draft.workflow_id;
  const preview = await get(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  assert.equal(preview.eligible_for_repeated_runs, true);
  const authority = ensure(await call(path + '/execution-authorities', { state, method: 'POST', body: {
    workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from,
    valid_until: preview.suggested_bounds.valid_until, max_runs: 10, activation: { expected_current_version_id: null },
  } }), 201, 'approve the local fixture');
  return { id: draft.workflow_id, version: draft.version_id, authority: authority.id, name, slug };
}

async function detail(id) {
  const path = '/v1/executions/' + id;
  for (let attempt = 0; attempt < 30; attempt++) {
    const run = await get(path);
    if (['succeeded', 'failed', 'aborted', 'timed_out'].includes(run.status)) return run;
    await pause(300);
  }
  throw new Error('Execution was not terminal ' + id);
}
async function run(fixture, marker, fail) {
  const receipt = ensure(await call('/v1/executions', { method: 'POST', body: {
    source: 'saved', workflow_id: fixture.id, input: { marker, fail },
    execution_authority_id: fixture.authority,
  } }), 200, 'start the approved workflow');
  const row = await detail(receipt.execution_id);
  assert.equal(row.status, fail ? 'failed' : 'succeeded', JSON.stringify(row.error));
  assert.equal(row.workflow_version_id, fixture.version);
  assert.equal(row.execution_authority_id, fixture.authority);
  return { id: receipt.execution_id, status: row.status, version: row.workflow_version_id,
    source: row.request_source, started_at: row.started_at, marker };
}
async function audit(id) {
  return items(await get('/v1/audit-log?execution_id=' + id)).map(row => ({
    id: row.id, action: row.action, actor_id: row.actor_id, resource_id: row.resource_id, result: row.result,
  }));
}
async function check(label, acceptance, page, exercise) {
  const entry = { goal: label, acceptance };
  report.cases.push(entry);
  try {
    entry.evidence = await exercise();
    entry.status = entry.evidence?.verdict ?? 'passed';
  } catch (error) {
    caseFailed = true;
    entry.status = 'unverified';
    entry.reason = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1400);
    entry.url = new URL(page.url()).pathname + new URL(page.url()).search;
    entry.visible = (await page.locator('body').innerText().catch(() => '')).slice(-2600);
  }
  await page.screenshot({ path: out + '/' + label + '.png', animations: 'disabled' }).catch(() => {});
  persist();
}
async function goto(page, path) {
  await page.goto(env.QA_BASE + '/cockpit' + path, { waitUntil: 'domcontentloaded' });
}
const runPath = id => '/runs/' + id;
async function choose(page, testId, value) {
  let field = page.getByTestId(testId).filter({ visible: true }).first();
  const opener = page.getByTestId('resource-runs').getByTestId('filter-bar-open').filter({ visible: true });
  await field.or(opener).first().waitFor();
  const compact = !(await field.isVisible());
  if (compact) {
    await opener.click();
    field = page.getByTestId('filter-bar-sheet').getByTestId(testId);
  }
  if (await field.evaluate(el => el.tagName === 'SELECT')) {
    await field.selectOption({ value });
  } else {
    await field.click();
    await page.getByTestId(testId + '-option-' + value).filter({ visible: true }).first().click();
  }
  const apply = page.getByTestId(compact ? 'filter-bar-apply' : 'filter-bar-panel-apply').filter({ visible: true }).first();
  if (await apply.isVisible()) await apply.click();
}
async function rows(page, ids) {
  const links = page.getByTestId("resource-runs").or(page.getByTestId("workflow-history")).locator('a[href*="/runs/"]:visible');
  const extract = () => links.evaluateAll(anchors => [...new Set(anchors.map(a => new URL(a.href).pathname.split('/').at(-1)))]);
  for (let n = 0; n < 30; n++) {
    const observed = await extract();
    if (JSON.stringify([...observed].sort()) === JSON.stringify([...ids].sort())) return observed;
    await pause(300);
  }
  assert.deepEqual(await extract(), ids, 'visible Cockpit history links');
}

try {
  assert.equal((await get('/health')).version, subjectEngineVersion(env, PIN.tag));
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'history-operator@subkit-qa.example', tenant_name: 'Workflow history QA',
    llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'History operator',
  } }), 201, 'user key').plaintext_key;
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE });
  try {
    const state = await signIn(browser);
    const { page } = state;
    page.setDefaultTimeout(9000);
    page.on('pageerror', err => consoleErrors.push(err.name));
    await goto(page, '/workflows');
    const skip = page.getByTestId('setup-skip');
    try {
      await skip.waitFor({ timeout: 2500 });
      await skip.click();
      await skip.waitFor({ state: 'hidden' });
    } catch {
      if (await skip.isVisible()) throw new Error('Setup overlay could not be dismissed');
    }
    const a = await makeWorkflow(nameA, 'history-alpha', state);
    const b = await makeWorkflow(nameB, 'history-bravo', state);
    report.workflows = { a, b };
    runs.old = await run(a, resultMarker, false);
    await pause(1100);
    runs.bFail = await run(b, 'HISTORY_BRAVO_FAILURE', true);
    const cli = spawnSync(env.QA_RUNTIME + '/subkit', ['workflows', 'run', b.id, '--input', '{"marker":"HISTORY_BRAVO_CLI"}'], {
      encoding: 'utf8', timeout: 25000, env: { PATH: env.PATH, HOME: env.QA_RUNTIME + '/home',
        SUBKIT_ENGINE_URL: env.QA_BASE, SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1', NO_COLOR: '1' },
    });
    assert.equal(cli.status, 0, 'approved Bravo CLI execution');
    const bravos = items(await get('/v1/executions?workflow_id=' + b.id));
    const cliRow = bravos.find(row => row.id !== runs.bFail.id);
    assert.equal(cliRow?.status, 'succeeded');
    assert.equal(cliRow.request_source, 'cli');
    runs.bCli = { id: cliRow.id, source: cliRow.request_source, status: cliRow.status };
    runs.aFail = await run(a, 'HISTORY_ALPHA_NEW', true);
    report.runs = runs;
    persist();
    const all = Object.values(runs).map(row => row.id);
    const openHistory = path => goto(page, path ?? '/?runs=all');
    const controls = 'runs-workflow-choice';
    await check('workflow-filter', 'Select Alpha, then Bravo; both lists show only IDs for the active workflow', page, async () => {
      await openHistory();
      await rows(page, all);
      await choose(page, controls, a.id);
      const alpha = await rows(page, [runs.old.id, runs.aFail.id]);
      await choose(page, controls, b.id);
      const bravo = await rows(page, [runs.bFail.id, runs.bCli.id]);
      return { alpha, bravo };
    });
    await check('result-filter', 'Failed includes both failed runs and excludes both succeeded runs', page, async () => {
      await openHistory();
      await choose(page, 'runs-status-filter', 'failed');
      return { failed: await rows(page, [runs.aFail.id, runs.bFail.id]) };
    });
    await check('source-filter', 'CLI source includes the real CLI run only', page, async () => {
      await openHistory();
      await choose(page, 'runs-source-filter', 'cli');
      return { cli: await rows(page, [runs.bCli.id]) };
    });
    await check('search-filter', 'Search for Alpha and verify the exact workflow run IDs', page, async () => {
      await openHistory();
      await page.getByTestId('runs-search').or(page.getByTestId('runs-search-panel')).filter({ visible: true }).first().fill(nameA);
      return { alpha: await rows(page, [runs.old.id, runs.aFail.id]) };
    });
    await check('time-window', 'An explicit start-time window excludes the older Alpha run', page, async () => {
      const from = new Date(Date.parse(runs.old.started_at) + 100).toISOString();
      await openHistory('/?runs=all&runs_from=' + encodeURIComponent(from));
      return { from, shown: await rows(page, [runs.aFail.id, runs.bFail.id, runs.bCli.id]) };
    });
    await check('persisted-filter-navigation', 'Workflow and status filters survive reload and Back from a run', page, async () => {
      await openHistory();
      await choose(page, controls, b.id);
      await choose(page, 'runs-status-filter', 'failed');
      await rows(page, [runs.bFail.id]);
      await page.waitForURL(url => url.searchParams.get('runs_workflow') === b.id && url.searchParams.get('runs_status') === 'failed');
      const address = new URL(page.url()).search;
      await page.reload();
      const afterReload = await rows(page, [runs.bFail.id]);
      await page.locator('a[href*="' + runPath(runs.bFail.id) + '"]:visible').first().click();
      await page.getByTestId('run-detail-body').waitFor();
      await page.goBack();
      const afterBack = await rows(page, [runs.bFail.id]);
      return { address, afterReload, afterBack };
    });
    await check('workflow-local-history', 'Each workflow timeline opens only its own execution IDs', page, async () => {
      const seen = {};
      for (const [fixture, expected] of [[a, [runs.old.id, runs.aFail.id]], [b, [runs.bCli.id, runs.bFail.id]]]) {
        const path = '/workflows/' + fixture.id + '#workflow-section-history';
        const buttons = page.getByTestId('workflow-history').locator('button[data-testid^="workflow-run-"]:visible');
        seen[fixture.slug] = [];
        for (let i = 0; i < expected.length; i++) {
          await goto(page, path);
          await buttons.nth(1).waitFor();
          assert.equal(await buttons.count(), expected.length);
          await buttons.nth(i).click();
          await page.waitForURL(/\/runs\//);
          seen[fixture.slug].push(new URL(page.url()).pathname.split('/').at(-1));
        }
        assert.deepEqual(seen[fixture.slug].sort(), expected.sort());
        await goto(page, path);
        await buttons.nth(1).waitFor();
      }
      return seen;
    });
    await check('older-direct-link', 'Direct link opens the older Alpha run and its unique result after newer runs exist', page, async () => {
      await goto(page, runPath(runs.old.id));
      await page.getByTestId('run-detail-body').getByText(resultMarker, { exact: true }).first().waitFor();
      const row = await detail(runs.old.id);
      assert.equal(row.workflow_id, a.id);
      assert.equal(row.status, 'succeeded');
      assert.match(row.result_markdown, new RegExp(resultMarker));
      return { execution_id: runs.old.id, result: row.result_markdown, version: row.workflow_version_id };
    });
    await check('failing-step-output', 'Known first-step output and failing step error can each be opened in Cockpit', page, async () => {
      await goto(page, runPath(runs.aFail.id));
      const steps = items(await get('/v1/executions/' + runs.aFail.id + '/steps'));
      assert.equal(steps[0].status, 'succeeded');
      assert.equal(steps[1].status, 'failed');
      assert.match(JSON.stringify(steps[1].error), new RegExp(failMarker));
      const ui = [];
      for (const [index, text] of [[0, runs.aFail.marker], [1, failMarker]]) {
        await page.getByTestId('run-detail-step-' + index).click();
        const sheet = page.getByTestId('run-step-sheet');
        const technical = sheet.getByTestId('run-step-technical');
        const toggle = technical.getByTestId('run-step-technical-toggle');
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
        const block = technical.getByTestId(index === 0 ? 'run-step-output' : 'run-step-error');
        await block.locator('code').filter({ hasText: text }).waitFor({ state: 'visible', timeout: 7000 });
        assert.ok((await block.locator('code').innerText()).includes(text));
        ui.push({ step: steps[index].step_key, evidence: text });
        await page.screenshot({ path: out + '/step-' + index + '.png', animations: 'disabled' });
        await sheet.getByTestId('run-step-close').click();
      }
      return { execution_id: runs.aFail.id, steps: steps.map(s => ({ id: s.id, key: s.step_key, status: s.status,
        output: s.output_preview, error: s.error })), cockpit: ui };
    });
    await check('local-failure-attribution', 'Failure attribution distinguishes a local Code error from an external-system failure', page, async () => {
      await goto(page, runPath(runs.aFail.id));
      const outcome = page.getByTestId('run-detail-outcome').filter({ visible: true }).first();
      await outcome.waitFor();
      const wording = await outcome.innerText();
      const failed = items(await get('/v1/executions/' + runs.aFail.id + '/steps')).find(step => step.status === 'failed');
      assert.equal(failed.kind, 'transform');
      assert.match(JSON.stringify(failed.error), new RegExp(failMarker));
      assert.match(wording, /controlled-failure/);
      return { execution_id: runs.aFail.id, step: failed.step_key, kind: failed.kind, error: failed.error, wording,
        verdict: /external system/i.test(wording) ? 'confirmed-defect' : 'passed' };
    });
    await check('audit-link', 'Run header opens the audit trail filtered to the exact execution', page, async () => {
      await goto(page, runPath(runs.old.id));
      const row = await detail(runs.old.id);
      const link = page.getByTestId('run-detail-audit').filter({ visible: true }).first();
      await link.click();
      await page.waitForURL(url => url.pathname.endsWith('/audit'));
      assert.equal(new URL(page.url()).searchParams.get('resource_id'), runs.old.id);
      await page.getByTestId('resource-audit').waitFor();
      const entries = await audit(runs.old.id);
      assert.ok(entries.some(x => x.action === 'execution.completed'));
      return { trace_id: row.trace_id, entries };
    });
    await check('rerun-preserves-original', 'Cockpit rerun creates lineage and preserves original result, version and audit entries', page, async () => {
      const oldPath = '/v1/executions/' + runs.old.id;
      const before = await detail(runs.old.id);
      const stepOutputs = async executionPath => items(await get(executionPath + '/steps'))
        .map(step => ({ key: step.step_key, status: step.status, output: step.output_preview ?? step.result_preview }));
      const originalResult = { markdown: before.result_markdown, steps: await stepOutputs(oldPath) };
      assert.match(originalResult.markdown, new RegExp(resultMarker));
      const originalAudit = await audit(runs.old.id);
      assert.ok(originalAudit.length > 0);
      await goto(page, runPath(runs.old.id));
      const rerunButton = page.getByTestId('run-rerun-open').filter({ visible: true }).first();
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === oldPath + '/rerun'),
        rerunButton.click(),
      ]);
      assert.ok([200, 202].includes(response.status()));
      const { execution_id: newId } = await response.json();
      assert.notEqual(newId, runs.old.id);
      const rerun = await detail(newId);
      assert.equal(rerun.source_ref.rerun_of, runs.old.id);
      assert.equal(rerun.parent_execution_id, runs.old.id);
      assert.equal(rerun.workflow_version_id, before.workflow_version_id);
      assert.equal(rerun.status, 'succeeded');
      assert.equal(rerun.result_markdown, originalResult.markdown);
      assert.deepEqual(await stepOutputs('/v1/executions/' + newId), originalResult.steps);
      const after = await detail(runs.old.id);
      for (const field of ['id', 'status', 'trace_id', 'workflow_version_id', 'result_markdown', 'input']) assert.deepEqual(after[field], before[field]);
      assert.deepEqual(await stepOutputs(oldPath), originalResult.steps);
      const auditAfter = await audit(runs.old.id);
      for (const entry of originalAudit) assert.deepEqual(auditAfter.find(candidate => candidate.id === entry.id), entry);
      return { original_id: runs.old.id, rerun_id: newId, lineage: rerun.source_ref,
        version: rerun.workflow_version_id, audit_ids: originalAudit.map(entry => entry.id), result: originalResult };
    });
  } finally {
    await browser.close();
  }
} catch (error) {
  report.failure = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 2200);
}
report.runtime = { elapsed_seconds: (performance.now() - started) / 1000, browser_error_names: consoleErrors,
  max_rss_kib: process.resourceUsage().maxRSS };
persist();
console.log(JSON.stringify({ failure: report.failure, cases: report.cases.map(c => [c.goal, c.status, c.reason?.slice(0, 140)]) }));
if (report.failure || caseFailed) process.exitCode = 1;
