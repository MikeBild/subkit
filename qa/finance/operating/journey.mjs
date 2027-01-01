import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { subjectEngineVersion } from '../../exploratory/subject-version.mjs';

const env = process.env;
const release = JSON.parse(env.QA_RELEASE ?? "{}");
const base = env.QA_BASE;
const out = env.QA_USAGE_OUTPUT;
const report = {
  release: env.QA_RELEASE_TAG ?? release.tag ?? null, product_commit: release.product_commit ?? null,
  contract: release.product_commit ? 'https://github.com/MikeBild/subkit/blob/' + release.product_commit + '/apps/engine/src/http/reference/usage-and-costs.en.md' : null,
  persona: 'Workspace administrator reconciling AI reporting with a downstream accounting consumer',
  engine_sha256: env.QA_USAGE_ENGINE_SHA, machine_sha256: env.QA_USAGE_MACHINE_SHA,
  units: { tokens: 'individual tokens', rates: 'USD per million tokens', cost: 'USD' }, runs: [], goals: [],
};
const save = () => writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
const journal = () => readFileSync(out + '/provider-journal.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
let key;
let tenant;
let browser;
let page;
let stage = 'bootstrap';
const authorities = new Map();
const record = data => appendFileSync(out + '/http.jsonl', JSON.stringify(data) + '\n');

async function api(path, { method = 'GET', body, credential = key, expected = 200 } = {}) {
  const response = await fetch(base + path, {
    method, headers: { ...(credential ? { Authorization: 'Bearer ' + credential } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
  });
  const value = await response.json().catch(() => null);
  record({ surface: 'api', stage, method, path, status: response.status, code: value?.code });
  assert.equal(response.status, expected, method + ' ' + path + ' ' + (value?.code ?? '') +
    ' ' + (response.ok ? '' : (value?.message ?? '').replace(/wf_live_[\w-]+/g, '[redacted]')));
  return value;
}
const settings = (name, value) => api('/v1/settings/' + name + '?tenant=' + tenant,
  value === undefined ? {} : { method: 'PUT', body: { value } });
const csvConsumer = fileURLToPath(new URL('./consume.py', import.meta.url));
const stats = params => api('/v1/stats/llm?' + new URLSearchParams({ bucket: 'hour', tz: 'UTC', ...params }));
const rateA = { model: 'usage-meter-a', input_per_mtok: 10, output_per_mtok: 20 };
const newRateA = { ...rateA, input_per_mtok: 15, output_per_mtok: 30 };
const label = id => page.getByTestId(id).filter({ visible: true }).first();
const screenshot = (name, fullPage = true) => page.screenshot({ path: out + '/' + name + '.png', fullPage,
  mask: [page.locator('input[name=api_key]')], animations: 'disabled' });
const total = data => ({ calls: data.totals.calls.total, input: data.totals.tokens.prompt,
  output: data.totals.tokens.completion, cache_read: data.totals.tokens.cache_read,
  cache_written: data.totals.tokens.cache_creation });
const meter = rows => rows.reduce((sum, row) => ({ calls: sum.calls + 1,
  input: sum.input + row.input_tokens, output: sum.output + row.output_tokens,
  cache_read: sum.cache_read + row.cache_read_tokens, cache_written: sum.cache_written + row.cache_write_tokens }),
{ calls: 0, input: 0, output: 0, cache_read: 0, cache_written: 0 });
const equalCost = (actual, expected) => assert.ok(typeof actual === 'number' && Math.abs(actual - expected) < 1e-10,
  'expected USD ' + expected + ', observed ' + actual);
const cost = (row, rate) => (row.input_tokens * rate.input_per_mtok + row.output_tokens * rate.output_per_mtok) / 1e6;
const within = (row, bounds) => row.timestamp >= bounds.from && row.timestamp < bounds.to;

async function goal(id, expected, work) {
  stage = id;
  const entry = { id, expected, actual: {} };
  report.goals.push(entry);
  try {
    await work(entry.actual);
    entry.status = 'passed';
  } catch (error) {
    entry.status = 'needs_triage';
    entry.error = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1400);
    await screenshot(id + '-failed', false).catch(() => {});
    process.exitCode = 1;
  }
  save();
}

async function createWorkflow(name, marker, model, connector) {
  const path = '/v1/workflows';
  const draft = await api(path + '/drafts', { method: 'POST', expected: 201, body: { definition: {
    name, slug: name.toLowerCase().replaceAll(' ', '-'),
    input_schema: { type: 'object', properties: { marker: { type: 'string', enum: marker } }, required: ['marker'] },
    steps: [
      { id: 'payload', kind: 'transform', language: 'javascript',
        expression: `return {model:${JSON.stringify(model)},input:"Meter workload "+input.input.marker,max_output_tokens:64};` },
      { id: 'meter', kind: 'request', method: 'POST', connector_id: connector, path: '/v1/responses',
        side_effects: 'write', body: '${scope.payload.data}', boundary: { variables: {}, max_body_bytes: 4096, max_calls: 1 } },
    ],
  } } });
  const workflow = path + '/' + draft.workflow_id;
  const preview = await api(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  const approval = await page.evaluate(async ({ path, payload }) => {
    const session = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'x-subkit-csrf': session.csrf_token,
    }, body: JSON.stringify(payload) });
    const body = await response.json();
    return { status: response.status, id: body.id, code: body.code, message: body.message };
  }, { path: workflow + '/execution-authorities', payload: {
    workflow_version_id: draft.version_id,
    activation: { expected_current_version_id: null },
    expected_manifest_digest: preview.digest, execution_environment: 'dev',
    valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
    max_runs: marker.length,
  } });
  record({ surface: 'cockpit-session', stage, ...approval });
  assert.equal(approval.status, 201, JSON.stringify(approval));
  assert.ok(approval.id);
  authorities.set(draft.workflow_id, approval.id);
  assert.equal((await api(workflow)).current_version_id, draft.version_id);
  return draft.workflow_id;
}

async function execute(workflow, marker) {
  const started = await api('/v1/executions', { method: 'POST', body: {
    source: 'saved', workflow_id: workflow, input: { marker }, idempotency_key: 'usage-' + marker,
    execution_authority_id: authorities.get(workflow),
  } });
  const path = '/v1/executions/' + started.execution_id;
  for (let retry = 0; retry < 45; retry++) {
    const detail = await api(path);
    if (!['queued', 'running'].includes(detail.status)) {
      const steps = (await api(path + '/steps')).items;
      report.runs.push({ workflow, execution: started.execution_id, marker, status: detail.status,
        step: steps.find(item => item.step_key === 'meter') });
      save();
      assert.equal(detail.status, 'succeeded', JSON.stringify(detail.error ?? steps.map(x => x.error)));
      assert.equal(report.runs.at(-1).step?.held, false, 'meter step must be released');
      return started.execution_id;
    }
    await pause(400);
  }
  throw new Error('Execution did not settle for ' + marker);
}

try {
  assert.equal((await api('/health')).version, subjectEngineVersion(env));
  const boot = await api('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_USAGE_BOOTSTRAP, admin_email: 'usage-operator@example.test',
    tenant_name: 'Synthetic Usage Reporting', llm_provider: 'openai', llm_api_key: 'synthetic-offline',
  } });
  tenant = boot.tenant_id;
  key = (await api('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, expected: 201,
    body: { owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic usage operator' } })).plaintext_key;
  await api('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } });
  await api('/v1/settings/egress.provider_hosts_extra', { method: 'PUT', body: { value: ['127.0.0.1'] } });
  await settings('tokens.prices', [rateA]);
  const connector = await api('/v1/connectors', { method: 'POST', expected: 201, body: {
    slug: 'offline-usage-provider', name: 'Offline usage provider', environment: 'dev',
    driver: 'http', auth_type: 'none', base_url: env.QA_USAGE_PROVIDER,
    config: { probe_endpoint: { method: 'GET', path: '/v1/models', expected_status: [200, 200] } },
  } });
  stage = 'browser-start';
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium' });
  report.chromium = browser.version();
  page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 1440, height: 1000 },
    acceptDownloads: true });
  page.setDefaultTimeout(10000);
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.pathname === '/v1/stats/llm') record({ surface: 'cockpit', stage,
      path: url.pathname, query: Object.fromEntries(url.searchParams), status: response.status() });
  });
  stage = 'cockpit-login';
  await page.goto(base);
  await label('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = label('setup-skip');
  const ready = label('nav-settings');
  await ready.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await ready.waitFor();

  stage = 'approve-fixture-workflows';
  const alpha = await createWorkflow('Meter Alpha', ['ALPHA-1', 'ALPHA-2'], rateA.model, connector.id);
  const beta = await createWorkflow('Meter Beta', ['BETA-1'], 'usage-meter-b', connector.id);
  const from = new Date().toISOString();
  stage = 'initial-workloads';
  const alphaFirst = await execute(alpha, 'ALPHA-1');
  const betaFirst = await execute(beta, 'BETA-1');
  const initial = { from, to: new Date().toISOString() };
  report.baseline_window = initial;
  const initialJournal = journal().filter(row => within(row, initial));
  assert.deepEqual(initialJournal.map(row => row.marker), ['ALPHA-1', 'BETA-1']);
  report.baseline_provider = initialJournal;
  stage = 'usage-breakdown';
  const usage = new URL('/cockpit/usage', base);
  await page.goto(usage.href, { waitUntil: 'domcontentloaded' });
  await page.waitForURL(url => url.origin === usage.origin && url.pathname === usage.pathname);
  await label('usage-tab-breakdown').click();
  await label('usage-window-24h').click();
  await label('usage-kpi-calls').waitFor();
  await screenshot('usage-baseline');

  await goal('reconcile-selected-workflow-against-overall',
    'The selected workflow totals reflect only its provider call. Both workflows reconcile to the workspace total.', async o => {
    o.overall = await stats(initial);
    o.alpha = await stats({ ...initial, workflow_id: alpha });
    o.beta = await stats({ ...initial, workflow_id: beta });
    o.rows = await stats({ ...initial, group_by: 'workflow' });
    assert.deepEqual(total(o.overall), meter(initialJournal));
    assert.deepEqual(total(o.alpha), meter([initialJournal[0]]));
    assert.deepEqual(total(o.beta), meter([initialJournal[1]]));
    assert.deepEqual(Object.fromEntries(o.rows.groups.map(row => [row.key.workflow, row.totals.calls])),
      { [alpha]: 1, [beta]: 1 });
    const breakdown = label('usage-breakdown');
    o.workflow_rows = await breakdown.getByTestId('usage-row-name').filter({ visible: true }).allTextContents();
    await breakdown.getByText('Meter Alpha', { exact: true }).filter({ visible: true }).first().click();
    await label('usage-workflow-sheet').waitFor();
    const link = label('usage-sheet-link-' + alphaFirst);
    await link.waitFor();
    o.alpha_link = await link.getAttribute('href');
    o.alpha_sheet = await label('usage-workflow-sheet').innerText();
    assert.ok(o.alpha_link.includes(alphaFirst));
    assert.match(o.alpha_sheet, /\$1\.80/);
    await screenshot('usage-workflow-alpha', false);
    await page.keyboard.press('Escape');
  });

  await goal('reconcile-model-breakdown-and-run-detail',
    'Model subtotals and per-execution readback agree with the independent meter journal in individual tokens.', async o => {
    o.models = await stats({ ...initial, group_by: 'model' });
    o.executions = await stats({ ...initial, group_by: 'execution' });
    assert.deepEqual(total(o.models), meter(initialJournal));
    for (const [idx, id] of [alphaFirst, betaFirst].entries()) {
      const row = initialJournal[idx];
      const model = o.models.groups.find(group => group.key.model === row.model);
      const execution = o.executions.groups.find(group => group.key.execution === id);
      for (const group of [model, execution]) {
        assert.equal(group?.totals.calls, 1);
        assert.equal(group.totals.tokens.prompt, row.input_tokens);
        assert.equal(group.totals.tokens.completion, row.output_tokens);
      }
    }
    o.run_details = await Promise.all([alphaFirst, betaFirst].map(id => api('/v1/executions/' + id + '/cost')));
    for (const [idx, detail] of o.run_details.entries()) {
      assert.equal(detail.llm.calls, 1);
      assert.equal(detail.llm.prompt_tokens, initialJournal[idx].input_tokens);
      assert.equal(detail.llm.completion_tokens, initialJournal[idx].output_tokens);
    }
    await label('usage-grouping').getByText('Model', { exact: true }).filter({ visible: true }).first().click();
    await label('usage-breakdown').getByText(rateA.model, { exact: true }).filter({ visible: true }).first().waitFor();
    o.model_table = await label('usage-breakdown').innerText();
    await screenshot('usage-model-breakdown');
  });

  await goal('distinguish-priced-and-unpriced-usage',
    'The known model contributes USD 1.80. The unpriced model still contributes tokens and calls, with a workspace cost floor.', async o => {
    o.mixed = await stats(initial);
    o.priced = await stats({ ...initial, model: rateA.model });
    o.unpriced = await stats({ ...initial, model: 'usage-meter-b' });
    o.cost_tile = await label('usage-kpi-cost').innerText();
    equalCost(o.mixed.cost.amount, cost(initialJournal[0], rateA));
    assert.equal(o.mixed.cost.currency, 'USD');
    assert.equal(o.mixed.cost.unpriced_calls, 1);
    assert.deepEqual(o.mixed.cost.unpriced_models, ['usage-meter-b']);
    assert.equal(o.priced.cost.unpriced_calls, 0);
    assert.deepEqual(o.unpriced.cost.price_sources, []);
    assert.equal(o.unpriced.cost.unpriced_calls, 1);
    assert.deepEqual(o.unpriced.cost.unpriced_models, ['usage-meter-b']);
    assert.deepEqual(total(o.unpriced), meter([initialJournal[1]]));
    assert.match(o.cost_tile, /at least/i);
    assert.match(o.cost_tile, /\$1\.80/);
    await screenshot('usage-mixed-pricing');
    await label('usage-grouping').getByText('Model', { exact: true }).filter({ visible: true }).first().click();
    await label('usage-breakdown').getByText('usage-meter-b', { exact: true }).filter({ visible: true }).first().click();
    o.unpriced_notice = await label('usage-model-unpriced').innerText();
    assert.match(o.unpriced_notice, /no price|without a price|unpriced/i);
    await screenshot('usage-unpriced-model', false);
    await page.keyboard.press('Escape');
  });

  await goal('correct-rate-and-reconcile-history-with-new-usage',
    'Saving a rate recalculates historical reports using current rates. The next execution uses that rate and leaves historical token counts intact.', async o => {
    o.before = await stats({ ...initial, workflow_id: alpha });
    await label('usage-grouping').getByText('Model', { exact: true }).filter({ visible: true }).first().click();
    await label('usage-breakdown').getByText(rateA.model, { exact: true }).filter({ visible: true }).first().click();
    await label('usage-price-change').click();
    await page.locator('#usage-price-input').fill(String(newRateA.input_per_mtok));
    await page.locator('#usage-price-output').fill(String(newRateA.output_per_mtok));
    await screenshot('usage-rate-correction', false);
    const [write] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/v1/settings/tokens.prices' && r.request().method() === 'PUT'),
      label('usage-price-save').click(),
    ]);
    o.write_http = write.status();
    o.write_query = Object.fromEntries(new URL(write.url()).searchParams);
    o.write_body = write.request().postDataJSON();
    o.write_response = await write.json();
    assert.equal(o.write_http, 200);
    await label('usage-price-dialog').waitFor({ state: 'hidden' });
    o.settings_reads = [];
    for (let attempt = 0; attempt < 8; attempt++) {
      const saved = (await settings('tokens.prices')).value.find(item => item.model === rateA.model);
      o.settings_reads.push(saved);
      if (saved?.input_per_mtok === newRateA.input_per_mtok && saved?.output_per_mtok === newRateA.output_per_mtok) break;
      await pause(300);
    }
    o.global_read = (await api('/v1/settings/tokens.prices')).value;
    o.settings = o.settings_reads.at(-1);
    o.historical_after = await stats({ ...initial, workflow_id: alpha });
    assert.deepEqual(total(o.historical_after), total(o.before));
    assert.equal(o.historical_after.cost.rates_basis, 'current');
    equalCost(o.before.cost.amount, cost(initialJournal[0], rateA));
    o.sheet_after_api = await label('usage-model-sheet').innerText();
    await pause(4000);
    o.sheet_before_reload = await label('usage-model-sheet').innerText();
    await screenshot('usage-price-after-save', false);
    await page.keyboard.press('Escape');
    await page.reload();
    await label('usage-breakdown').getByText(rateA.model, { exact: true }).filter({ visible: true }).first().click();
    o.sheet_after_reload = await label('usage-model-sheet').innerText();
    await screenshot('usage-price-after-reload', false);
    await page.keyboard.press('Escape');
    await pause(50);
    const second = await execute(alpha, 'ALPHA-2');
    o.future_execution = second;
    o.future = await stats({ from: initial.to, to: new Date().toISOString(), workflow_id: alpha, group_by: 'execution' });
    const newRows = journal().filter(row => row.marker === 'ALPHA-2');
    assert.equal(newRows.length, 1);
    assert.deepEqual(total(o.future), meter(newRows));
    assert.equal(o.future.groups[0].key.execution, second);
    if (o.settings?.input_per_mtok !== newRateA.input_per_mtok || o.settings?.output_per_mtok !== newRateA.output_per_mtok) {
      o.api_control_write = await settings('tokens.prices', [newRateA]);
      o.api_control_setting = (await settings('tokens.prices')).value;
      o.api_control_history = await stats({ ...initial, workflow_id: alpha });
    }
    assert.equal(o.settings?.input_per_mtok, newRateA.input_per_mtok);
    assert.equal(o.settings?.output_per_mtok, newRateA.output_per_mtok);
    equalCost(o.historical_after.cost.amount, cost(initialJournal[0], newRateA));
    equalCost(o.future.cost.amount, cost(newRows[0], newRateA));
    assert.match(o.sheet_after_reload, /\$2\.70/);
    assert.match(o.sheet_before_reload, /\$2\.70/, 'the already open model detail should refresh after a saved price becomes active');
  });

  await goal('accounting-consumer-opens-filtered-usage-export',
    'Cockpit exports the selected time window. A separate CSV consumer reconciles exact token counts, USD, and unpriced blanks and excludes the later run.', async o => {
    if (!report.runs.some(row => row.marker === 'ALPHA-2')) await execute(alpha, 'ALPHA-2');
    assert.equal(journal().filter(row => row.marker === 'ALPHA-2').length, 1, 'out-of-window control exists');
    const exportRate = (await settings('tokens.prices')).value.find(item => item.model === rateA.model);
    o.applied_rate = exportRate;
    // Freeze only the export clock so the later live call is outside the ordinary 24-hour selection.
    await page.clock.setFixedTime(new Date(initial.to));
    await page.reload();
    await label('usage-kpi-calls').waitFor();
    await label('usage-settings-menu').click();
    await label('usage-export').click();
    await screenshot('usage-export-dialog', false);
    const grouping = /^v(?:[0-9]|1[0-3])\.\d+\.\d+$/.test(report.release)
      ? 'flow,model' : 'flow,model,connection,region';
    const [download, exported] = await Promise.all([
      page.waitForEvent('download'),
      page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.origin === usage.origin && url.pathname === '/v1/stats/llm' && url.searchParams.get('group_by') === grouping;
      }),
      label('usage-export-run').click(),
    ]);
    assert.equal(await download.failure(), null);
    o.request = Object.fromEntries(new URL(exported.url()).searchParams);
    assert.equal(exported.status(), 200);
    o.filename = download.suggestedFilename();
    const path = out + '/usage-selected-window.csv';
    await download.saveAs(path);
    o.consumer = JSON.parse(execFileSync('python3', [csvConsumer, path, report.release], {
      encoding: 'utf8', input: JSON.stringify(await exported.json()),
    }));
    writeFileSync(out + '/consumer.json', JSON.stringify(o.consumer, null, 2) + '\n');
    assert.equal(o.request.to, initial.to);
    const counted = journal().filter(row => row.marker && within(row, o.request));
    o.meter_rows = counted;
    assert.ok(o.consumer.active_rows.every(row => row.Origin === 'Workflow runs'));
    assert.deepEqual(counted.map(row => row.marker), ['ALPHA-1', 'BETA-1']);
    assert.deepEqual(Object.keys(o.consumer.by_model).sort(), [rateA.model, 'usage-meter-b']);
    for (const row of counted) {
      const { cost: csvCost, currency, ...counts } = o.consumer.by_model[row.model];
      assert.deepEqual(counts, meter([row]));
      if (row.model === rateA.model) {
        equalCost(Number(csvCost), cost(row, exportRate));
        assert.deepEqual(currency, ['USD']);
      } else {
        assert.deepEqual(currency, ['']);
        assert.ok(o.consumer.active_rows.filter(r => r.Model === row.model).every(r => r.Cost === ''));
      }
    }
  });
} catch (error) {
  report.setup_error = { stage, message: String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 1500) };
  process.exitCode = 1;
  if (page) await screenshot('setup-failed').catch(() => {});
} finally {
  await browser?.close();
  save();
}
