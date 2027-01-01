import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const out = env.QA_FIRST_OUTPUT;
const report = {
  release: env.QA_RELEASE_TAG,
  engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA,
  machine_sha256: env.QA_FIRST_MACHINE_SHA,
  persona: 'Operations lead with workspace administrator permissions',
};
let key;
const get = async path => ensure(await call(path), 200, path);
const items = list => Array.isArray(list) ? list : list.items;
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
  const page = await browser.newPage({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 1720, height: 1000 } });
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
async function makeWorkflow(name, slug, state) {
  const definition = {
    name, slug, input_schema: { type: 'object', required: ['marker'], properties: {
      marker: { type: 'string' }, fail: { type: 'boolean' },
    } },
    steps: [
      { kind: 'transform', id: 'known-output', language: 'javascript',
        expression: 'return { result_markdown: "## Stats fixture result\\n" + input.input.marker, marker: input.input.marker };' },
      { kind: 'transform', id: 'controlled-failure', language: 'javascript',
        expression: 'if (input.input.fail) throw new Error("STATS_FIXTURE_FAILURE"); return input.scope["known-output"].data;' },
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

const minute = 60_000;
const floor = (time, size) => Math.floor(new Date(time).getTime() / size) * size;
const iso = time => new Date(time).toISOString();
function buckets(from, to, size, runs) {
  const counts = [];
  for (let ts = floor(from, size); ts < Date.parse(to); ts += size) {
    counts.push([iso(ts), runs.filter(run => floor(run.started_at, size) === ts).length]);
  }
  return counts;
}
const compact = group => group.buckets.map(row => [iso(row.ts), row.executions]);

async function series(window, runs) {
  const evidence = { window, expected: buckets(window.from, window.to, minute, runs), actual: {} };
  for (const fill of ['default', 'zero', 'none']) {
    const query = new URLSearchParams(window);
    if (fill !== 'default') query.set('fill', fill);
    evidence.actual[fill] = await get('/v1/stats/executions?' + query);
  }
  return evidence;
}

async function overview(page, label, settledText) {
  const path = url => new URL(url).pathname;
  const timeout = { timeout: 15000 };
  const trend = page.waitForResponse(r => path(r.url()) === '/v1/stats/executions', timeout);
  const figures = page.waitForResponse(r => path(r.url()) === '/v1/stats/operating-figures', timeout);
  await page.goto(env.QA_BASE + '/cockpit');
  const [trendResponse, figuresResponse] = await Promise.all([trend, figures]);
  const runsCard = page.getByTestId('operations-figure-runs');
  const ratesCard = page.getByTestId('operations-figure-successRate');
  await page.getByText(settledText, { exact: true }).first().waitFor(timeout).catch(() => {});
  await runsCard.waitFor(timeout);
  const facts = async card => card.locator('..').evaluate(panel => ({
    text: panel.innerText,
    links: [...panel.querySelectorAll('a')].map(a => new URL(a.href).pathname + new URL(a.href).search),
    plot: [...panel.querySelectorAll('svg[role="img"]')].map(svg => ({
      label: svg.getAttribute('aria-label'),
      geometry: [...svg.querySelectorAll('path,polyline')].map(node => node.getAttribute('d') ?? node.getAttribute('points')),
    })),
  }));
  await page.screenshot({ path: out + '/' + label + '.png', fullPage: true, animations: 'disabled' });
  return {
    runs: await facts(runsCard),
    rate: await facts(ratesCard),
    trend: { status: trendResponse.status(), query: new URL(trendResponse.url()).search, body: await trendResponse.json() },
    figures: { status: figuresResponse.status(), body: await figuresResponse.json() },
  };
}

try {
  assert.equal((await get('/health')).version, subjectEngineVersion(env));
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'ops-lead@subkit-qa.example', tenant_name: 'Execution stats QA',
    llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic operations lead',
  } }), 201, 'operator key').plaintext_key;
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE || '/usr/bin/chromium' });
  report.chromium = browser.version();
  try {
    const state = await signIn(browser);
    const { page } = state;
    const skip = page.getByTestId('setup-skip');
    if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
    const from = iso(floor(Date.now(), minute) - 2 * minute);
    const windowEnding = () => ({ bucket: 'minute', tz: 'UTC', from, to: iso(Date.now() + 1000) });
    report.empty = {
      overview: await overview(page, 'overview-quiet', 'None in this window'),
      list: items(await get('/v1/executions')).map(run => run.id),
      series: await series(windowEnding(), []),
    };
    const fixture = await makeWorkflow('Operations sample workflow', 'operations-sample-workflow', state);
    const good = await run(fixture, 'stats-success', false);
    report.good = { execution: good, overview: await overview(page, 'overview-success', '100 %') };
    // Allow one entirely empty minute between the actual persisted runs.
    await pause(Math.max(0, floor(good.started_at, minute) + 2 * minute + 1500 - Date.now()));
    const bad = await run(fixture, 'stats-failure', true);
    const runs = [good, bad];
    const list = items(await get('/v1/executions')).map(({ id, status, started_at }) => ({ id, status, started_at }));
    report.mixed = { execution: bad, list,
      failure_steps: items(await get('/v1/executions/' + bad.id + '/steps')).map(({ step_key, status, error }) => ({ step_key, status, error })),
      overview: await overview(page, 'overview-mixed', '50 %'),
      series: await series(windowEnding(), runs),
    };
    // Browser-only transport fault is a diagnosis control for the ordinary quiet state.
    await page.route('**/v1/stats/operating-figures?*', route => route.fulfill({
      status: 503, contentType: 'application/json', body: '{"message":"Synthetic telemetry unavailable"}',
    }));
    report.unavailable = await overview(page, 'overview-telemetry-unavailable', 'Could not be read');
    await page.unrouteAll({ behavior: 'wait' });
    report.recovered = await overview(page, 'overview-restored', '50 %');
    assert.deepEqual(report.empty.list, []);
    assert.deepEqual(list.map(row => row.id).sort(), runs.map(row => row.id).sort());
    for (const snapshot of [report.empty, report.mixed]) {
      const { expected, actual } = snapshot.series;
      for (const fill of ['default', 'zero']) {
        assert.equal(actual[fill].groups.length, 1);
        assert.deepEqual(compact(actual[fill].groups[0]), expected);
      }
      assert.deepEqual(actual.none.groups.flatMap(compact), expected.filter(([, count]) => count > 0));
    }
    for (const [snapshot, count, rate] of [[report.good, 1, 100], [report.mixed, 2, 50], [{ overview: report.recovered }, 2, 50]]) {
      assert.match(snapshot.overview.runs.text, new RegExp('(?:^|\\n)' + count + '(?:\\n|$)'));
      assert.match(snapshot.overview.rate.text, new RegExp(rate + '\\s*%'));
      const { body } = snapshot.overview.trend;
      const visibleRuns = runs.slice(0, count);
      for (const group of body.groups) {
        const expected = buckets(body.from, body.to, 60 * minute, visibleRuns.filter(run => run.status === group.key.status));
        assert.deepEqual(compact(group), expected);
      }
      assert.equal(body.groups.flatMap(compact).reduce((sum, [, value]) => sum + value, 0), count);
      const countSeries = buckets(body.from, body.to, 60 * minute, visibleRuns).map(([, value]) => value);
      const max = Math.max(...countSeries);
      const expectedPoints = countSeries.map((value, index) => [
        Number((120 * index / (countSeries.length - 1)).toFixed(1)),
        Number((28 - 24 * value / max).toFixed(1)),
      ]);
      const paths = snapshot.overview.runs.plot.flatMap(plot => plot.geometry);
      assert.ok(paths.some(path => {
        const coordinates = [...path.matchAll(/[ML]([\d.]+),([\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
        return JSON.stringify(coordinates) === JSON.stringify(expectedPoints);
      }), 'Run sparkline must render the chronological hourly counts');
    }
    assert.match(report.empty.overview.runs.text, /None in this window/);
    assert.match(report.empty.overview.rate.text, /No runs to rate/);
    assert.match(report.mixed.overview.runs.text, /1 failed/);
    assert.match(report.unavailable.runs.text, /Could not be read/);
    report.result = 'passed';
  } finally {
    await browser.close();
  }
} catch (error) {
  report.result = 'unverified';
  report.error = error.message.replace(/(?:wf_live_|sk-)[\w-]+/g, '[redacted]').slice(0, 2600);
  process.exitCode = 1;
} finally {
  report.max_rss_kib = process.resourceUsage().maxRSS;
  writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ result: report.result, error: report.error }));
}
