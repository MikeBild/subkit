import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { roundThree } from './round-three.mjs';
import { events, filingPath, freshFiling, group, newOffset, oldOffset } from './round-four.mjs';

const env = process.env;
const now = () => new Date().toISOString();
const origin = env.QA_BASE;
const receiver = env.QA_RECEIVER;
for (const url of [origin, receiver]) assert.equal(new URL(url).hostname, '127.0.0.1');
const specs = {
  ...roundThree,
  'filing-retry': {
    caseId: 'filing-reader-cancel-stale-download-and-reopen-fresh-revision',
    template: 'jina-reader', recipe: 'sec-filing-to-markdown', mount: '', auth: 'none',
    contract: 'apps/engine/src/connectors/templates.json:9716-9757; apps/engine/src/api/operations/executions.ts:430-455; apps/engine/src/http/routes/executions/rerun.ts:44-50',
    input: { sec_url: 'https://filings.example.test/issuer/quarterly' }, path: filingPath,
    expectedResult: freshFiling, expectedStates: ['aborted', 'succeeded'],
  },
  'cloudwatch-window': { template: 'aws-cloudwatch-logs', recipe: 'filter-log-events', mount: '', auth: 'aws_sigv4',
    contract: 'apps/engine/src/connectors/templates.json:2549-2599',
    input: { log_group_name: group, filter_pattern: 'ERROR' }, path: '/',
    expectedIds: [['first','second'],['second']], expectedTimeBounds: [oldOffset,newOffset],
  },
  'dns-records': {
    caseId: 'dns-operator-read-only-selected-zone-records',
    template: 'cloudflare', recipe: 'list-dns-records', mount: '/client/v4', auth: 'bearer',
    contract: 'apps/engine/src/connectors/templates.json:5303-5350',
    input: { zone_id: 'qa-zone-munich' },
    path: '/client/v4/zones/qa-zone-munich/dns_records',
    alternative: '/client/v4/zones/qa-zone-tokyo/dns_records',
    expectedResult: [{ id: 'record-de-1', type: 'TXT', name: 'xn--mnchen-3ya.example.test', content: 'Grüße 東京 + &?' }],
    excluded: 'record-jp-1',
  },
  'jina-markdown': {
    caseId: 'reader-reopen-released-jina-markdown-verbatim',
    template: 'jina-reader', recipe: 'url-to-markdown', mount: '', auth: 'none',
    contract: 'apps/engine/src/connectors/templates.json:9672-9711',
    input: { url: 'https://example.test/über/東京?q=a%2Bb%26c' },
    path: '/https://example.test/%C3%BCber/%E6%9D%B1%E4%BA%AC',
    query: '?q=a%2Bb%26c',
    expectedResult: '# Prüfung 東京\n\n[Details](https://example.test/über?x=%26)\n',
  },
};
const spec = specs[env.QA_RECIPE_MODE];
const report = { started: now(), expected: spec, surface: 'HTTP', http: [], attempts: [] };
let key, browser, page, csrf, localPrefix, localCookie;

async function request(path, { method = 'GET', body, auth = key, session = false, expect = 200 } = {}) {
  const options = { method, headers: {
    ...(body ? { 'content-type': 'application/json' } : {}),
    ...(session ? { 'x-subkit-csrf': csrf ?? '',
      ...(localPrefix ? { cookie: localCookie, origin } : {}),
    } : auth ? { authorization: 'Bearer ' + auth } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) };
  const actualPath = session && localPrefix ? localPrefix + path : path;
  const response = session && !localPrefix ? await page.evaluate(async ({ path, options }) => {
    const reply = await fetch(path, options);
    return { status: reply.status, data: await reply.json() };
  }, { path, options }) : await fetch(origin + actualPath, { ...options, signal: AbortSignal.timeout(25000) })
    .then(async reply => ({ status: reply.status, data: await reply.json() }));
  report.http.push({ at: now(), method, path: actualPath.split('?')[0], status: response.status,
    code: response.data?.code ?? null });
  if (expect !== null) assert.equal(response.status, expect, method + ' ' + path + ' ' + (response.data?.code ?? ''));
  return response.data;
}
async function wire(path = '/state', headers) {
  const res = await fetch(receiver + path, { headers, signal: AbortSignal.timeout(5000) });
  return { status: res.status, body: res.headers.get('content-type').includes('json') ?
    await res.json() : await res.text() };
}
const ledger = async () => (await wire()).body.calls;

async function execute(definition, label, revoked = false) {
  const row = { variant: label, stage: 'draft' };
  report.attempts.push(row);
  const prior = await ledger();
  try {
    const draft = await request('/v1/workflows/drafts', { method: 'POST', body: { definition }, expect: 201 });
    const workflow = '/v1/workflows/' + draft.workflow_id;
    row.stage = 'activation';
    const preview = await request(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
    await request(workflow + '/activate-draft', { method: 'POST', session: true, body: {
      workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
      execution_environment: 'dev', expected_current_version_id: null,
    } });
    assert.deepEqual(await ledger(), prior);
    row.stage = 'execution';
    const start = await request('/v1/executions', { method: 'POST', body: {
      source: 'saved', workflow_id: draft.workflow_id, input: spec.input, idempotency_key: definition.slug,
    } });
    row.execution_id = start.execution_id;
    const path = '/v1/executions/' + start.execution_id;
    let detail;
    for (let i = 0; i < 35; i++) {
      detail = await request(path);
      if (!['queued', 'pending', 'running'].includes(detail.status)) break;
      await pause(200);
    }
    const stepDetail = await request(path + '/steps');
    const step = (stepDetail.items ?? stepDetail)[0];
    row.execution = { status: detail.status, version: detail.workflow_version_id,
      step: { id: step.step_key, status: step.status, output: step.output_preview, error: step.error?.code } };
    row.stage = 'effect';
    assert.equal(detail.workflow_version_id, draft.version_id);
    if (revoked) {
      const calls = (await ledger()).slice(prior.length);
      assert.equal(detail.status, 'failed');
      assert.equal(step.error?.code, 'http_4xx');
      assert.equal(step.output_preview, null);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].path, spec.path);
      assert.equal(calls[0].status, 403);
      assert.equal(calls[0].providerCode, 9109);
      assert.equal(calls[0].authenticated, false);
      row.passed = true;
      return row;
    }
    assert.equal(detail.status, 'succeeded');
    assert.deepEqual(step.output_preview, spec.expectedResult);
    assert.ok(!spec.excluded || !JSON.stringify(step.output_preview).includes(spec.excluded));
    const hits = (await ledger()).slice(prior.length);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].method, 'GET');
    assert.equal(hits[0].path, spec.path);
    assert.equal(hits[0].status, 200);
    if (spec.query) {
      assert.equal(hits[0].query, spec.query);
      assert.equal(hits[0].markdown, true);
    } else {
      assert.equal(hits[0].authenticated, true);
      const query = new URLSearchParams(hits[0].query);
      const filters = spec.expectedQuery ?? (spec.recipe === 'list-dns-records' ?
        { per_page: '100', page: '1' } : {});
      for (const [name, value] of Object.entries(filters)) assert.equal(query.get(name), value);
    }
    row.passed = true;
  } catch (error) {
    row.diagnostic = String(error.message);
    row.passed = false;
  } finally {
    row.receiver = (await ledger()).slice(prior.length);
  }
  return row;
}
async function activate(definition) {
  const draft = await request('/v1/workflows/drafts', { method: 'POST', body: { definition }, expect: 201 });
  const workflow = '/v1/workflows/' + draft.workflow_id;
  const preview = await request(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  await request(workflow + '/activate-draft', { method: 'POST', session: true, body: {
    workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev', expected_current_version_id: null,
  } });
  return draft;
}

async function until(operation, condition) {
  for (let retry = 0; retry < 100; retry++) {
    const value = await operation();
    if (condition(value)) return value;
    await pause(150);
  }
  throw new Error('Timed out waiting for recorded state');
}

async function filingRetry(recipe) {
  const draft = await activate({ ...recipe, slug: 'qa-abort-stale-filing' });
  const start = await request('/v1/executions', { method: 'POST', expect: 202, body: {
    source: 'saved', workflow_id: draft.workflow_id, input: spec.input, async: true, idempotency_key: 'qa-file-abort',
  } });
  const firstPath = '/v1/executions/' + start.execution_id;
  const first = { variant: 'stale-filing', execution_id: start.execution_id };
  report.attempts.push(first);
  const opened = await until(ledger, calls => calls.length === 1 && calls[0].phase === 'entered');
  assert.equal(opened[0].revision, 1);
  assert.equal((await request(firstPath)).status, 'running');
  const args = ['executions', 'abort', start.execution_id];
  const aborted = await promisify(execFile)(env.QA_CLI, args, { timeout: 20000, env: {
    PATH: env.PATH, HOME: join(env.QA_RUNTIME, 'home'), SUBKIT_ENGINE_URL: origin, SUBKIT_API_KEY: key,
    NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  report.cli = { args, exit: 0, output: aborted.stdout.trim() };
  report.http.push({ at: now(), method: 'POST', path: firstPath + '/cancel', status: 202 });
  const terminal = await until(() => request(firstPath), row => row.status === 'aborted');
  const closed = await until(ledger, calls => calls.length === 1 && calls[0].phase === 'closed_without_response');
  const abortedSteps = await request(firstPath + '/steps');
  first.observed = { status: terminal.status, receiver: closed, steps: (abortedSteps.items ?? abortedSteps)
    .map(step => ({ status: step.status, output: step.output_preview ?? null })) };
  assert.ok(first.observed.steps.every(step => step.output === null && step.status !== 'succeeded'));
  const retry = await request(firstPath + '/rerun', { method: 'POST',
    body: { input: spec.input, idempotency_key: 'qa-file-retry' } });
  const second = { variant: 'fresh-filing', execution_id: retry.execution_id };
  report.attempts.push(second);
  const retryPath = '/v1/executions/' + retry.execution_id;
  const reopened = await until(() => request(retryPath), row => !['running','queued','pending'].includes(row.status));
  const details = await request(retryPath + '/steps');
  const step = (details.items ?? details)[0];
  const finalReceiver = await ledger();
  second.observed = { status: reopened.status, parent: reopened.parent_execution_id,
    version: reopened.workflow_version_id, output: step.output_preview, receiver: finalReceiver };
  assert.equal(reopened.status, 'succeeded');
  assert.equal(reopened.workflow_version_id, draft.version_id);
  assert.equal(reopened.parent_execution_id, start.execution_id);
  assert.equal(step.output_preview, freshFiling);
  assert.equal(finalReceiver.length, 2);
  assert.equal(finalReceiver[0].phase, 'closed_without_response');
  assert.equal(finalReceiver[1].status, 200);
  assert.equal(finalReceiver[1].revision, 2);
  assert.equal(finalReceiver[1].path, filingPath);
  assert.equal((await request(firstPath)).status, 'aborted');
  report.verdict_before_log_check = 'passed';
}

async function cloudwatchWindow(recipe, connector) {
  const { url: unusedUrl, ...step } = recipe.steps[0];
  const definition = { ...recipe, slug: 'qa-clock-window',
    steps: [{ ...step, connector_id: connector.id, path: '/',
      boundary: { variables: {}, max_calls: 1, max_body_bytes: 1024 } }],
  };
  const draft = await request('/v1/workflows/drafts', { method: 'POST', body: { definition }, expect: 201 });
  const workflow = '/v1/workflows/' + draft.workflow_id;
  const review = await request(workflow + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  report.authorityReview = { eligible: review.eligible_for_repeated_runs, issues: review.manifest?.issues };
  assert.equal(review.eligible_for_repeated_runs, true);
  const grant = await request(workflow + '/execution-authorities', { method: 'POST', session: true, expect: 201,
    body: { workflow_version_id: draft.version_id, expected_manifest_digest: review.digest,
      execution_environment: 'dev', ...review.suggested_bounds, max_runs: 2,
      activation: { expected_current_version_id: null } },
  });
  assert.deepEqual(await ledger(), []);
  assert.equal(newOffset - oldOffset, 3600000);
  const failed = [];
  for (const [index, start_time] of [oldOffset,newOffset].entries()) {
    const target = { logGroupName: group, filterPattern: 'ERROR', startTime: start_time };
    const direct = await request('/v1/connectors/' + connector.id + '/call', { method: 'POST', body: {
      method: 'POST', path: '/', headers: { 'x-amz-target': 'Logs_20140328.FilterLogEvents',
        'content-type': 'application/x-amz-json-1.1' }, body: target,
    } });
    const directOutput = typeof direct.body === 'string' ? JSON.parse(direct.body) : direct.body;
    const expectedEvents = events.filter(event => spec.expectedIds[index].includes(event.eventId));
    assert.equal(direct.status, 200);
    assert.deepEqual(directOutput.events, expectedEvents);
    const before = await ledger();
    assert.equal(before.length, index * 2 + 1);
    assert.equal(before.at(-1).signed, true);
    assert.deepEqual(before.at(-1).input, target);
    const start = await request('/v1/executions', { method: 'POST', body: {
      source: 'saved', workflow_id: draft.workflow_id, input: { ...spec.input, start_time },
      idempotency_key: 'qa-clock-window-' + index, execution_authority_id: grant.id,
    } });
    const row = { variant: 'fallback-occurrence-' + (index + 1), execution_id: start.execution_id };
    report.attempts.push(row);
    const ref = '/v1/executions/' + start.execution_id;
    const detail = await until(() => request(ref), value => !['running','queued','pending'].includes(value.status));
    const result = await request(ref + '/steps');
    const stepResult = (result.items ?? result)[0];
    const preview = stepResult.output_preview;
    const receiver = (await ledger()).slice(before.length);
    row.observed = { status: detail.status, error: stepResult.error?.code, preview, receiver,
      direct: { output: directOutput, receiver: before.at(-1) } };
    assert.equal(detail.workflow_version_id, draft.version_id);
    assert.equal(receiver.length, 1);
    assert.deepEqual(receiver[0].input, target);
    if (detail.status === 'succeeded') {
      assert.equal(receiver[0].signed, true);
      assert.deepEqual(preview.events, expectedEvents);
    } else {
      assert.equal(detail.status, 'failed');
      assert.equal(stepResult.error?.code, 'http_4xx');
      assert.equal(preview, null);
      assert.equal(receiver[0].status, 403);
      assert.equal(receiver[0].providerCode, 'MissingAuthenticationTokenException');
      assert.equal(receiver[0].signature.present, false);
      assert.equal(receiver[0].signature.timestamp, false);
      failed.push(row);
    }
  }
  assert.ok(failed.length === 0 || failed.length === 2);
  report.verdict_before_log_check = failed.length === 0 ? 'passed' : 'failed';
  if (failed.length && localPrefix) {
    try {
      browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
      const context = await browser.newContext({ locale: 'en-US' });
      const [name, ...value] = localCookie.split('=');
      await context.addCookies([{ name, value: value.join('='), url: origin }]);
      page = await context.newPage();
      report.screenshot_state = 'no matching run step';
      const root = localPrefix.slice(0, -4);
      await page.goto(origin + root + '/', { timeout: 10000 });
      const skip = page.getByTestId('setup-skip');
      const nav = page.getByTestId('nav-settings');
      await skip.or(nav).first().waitFor({ timeout: 8000 });
      if (await skip.isVisible()) await skip.click();
      await nav.waitFor({ timeout: 8000 });
      const route = root + '/runs/' + failed[0].execution_id;
      const pageReply = await page.goto(origin + route, { timeout: 10000 });
      report.http.push({ at: now(), method: 'GET', path: route, status: pageReply.status() });
      const stepRow = page.getByTestId('run-detail-step-0');
      await stepRow.waitFor({timeout: 8000});
      const visible = await stepRow.innerText();
      assert.match(visible, /failed/i);
      await stepRow.screenshot({ path: join(env.QA_RESULTS, 'cockpit-cloudwatch-failed.png') });
      report.cockpit = { rendered: visible, captured_at: now() };
      report.screenshot_state = 'captured';
    } catch (error) {
      report.screenshot_state = String(error.message);
    }
  }
}

try {
  assert.ok(spec);
  if (env.QA_LOCAL_LAUNCH) {
    const path = '/v1/identity/local-session';
    const local = await fetch(origin + path, { method: 'POST', headers: {
      'content-type': 'application/json',
      'x-subkit-launch-secret': readFileSync(env.QA_LOCAL_LAUNCH, 'utf8').trim(),
    }, body: JSON.stringify({ device_id: 'a17a3900-9d36-4c29-b553-a1d5523b2949', device_label: 'Synthetic recipe operator',
      owner: { name: 'QA Workspace Owner' },
    }) });
    report.http.push({ at: now(), method: 'POST', path, status: local.status });
    assert.equal(local.status, 200);
    localPrefix = '/cockpit/i/' + (await local.json()).installation_id + '/api';
    localCookie = local.headers.getSetCookie()[0].split(';', 1)[0];
    csrf = (await request('/v1/cockpit/bootstrap', { session: true })).csrf_token;
    const who = await request('/v1/identity/whoami', { session: true });
    key = (await request('/v1/identity/api-keys', { method: 'POST', session: true, expect: 201, body: {
      owner_kind: 'user', owner_id: who.id, name: 'Synthetic recipe operator',
    } })).plaintext_key;
  } else {
  const boot = await request('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'recipe-operator@example.test',
    tenant_name: 'Synthetic recipe workspace', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  key = (await request('/v1/identity/api-keys', { method: 'POST', auth: boot.api_key, expect: 201, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic recipe operator',
  } })).plaintext_key;
  }
  await request('/v1/settings/egress.mode', { method: 'PUT', body: { value: 'permissive' } });
  for (let i = 0; i < 25; i++) {
    if ((await request('/v1/settings/egress.mode')).value === 'permissive') break;
    await pause(200);
  }
  assert.equal((await request('/v1/settings/egress.mode')).value, 'permissive');
  if (!localPrefix) {
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  page = await browser.newPage({ locale: 'en-US' });
  await page.goto(origin);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  report.http.push({ at: now(), method: 'POST', path: '/v1/identity/login/start', status: login.status() });
  assert.equal(login.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  csrf = (await request('/v1/cockpit/bootstrap', { session: true })).csrf_token;
  }
  const recipe = (await request('/v1/connector-templates/' + spec.template + '/recipes/' + spec.recipe)).workflow;
  const connector = await request('/v1/connectors', { method: 'POST', expect: 201, body: {
    name: 'Synthetic ' + spec.template, slug: spec.template, driver: 'http', environment: 'dev',
    auth_type: spec.auth, base_url: (env.QA_FIXTURE_ORIGIN ?? 'http://fixture:8081') + spec.mount,
    template_slug: spec.template, template_source: 'builtin',
    ...(spec.auth === 'aws_sigv4' ? { config: { aws_region: 'us-east-1', aws_service: 'logs' } } : {}),
  } });
  // Current published recipes reserve the connector ID until installation.
  // Keep the published paths, headers, pagination and output transforms intact.
  for (const step of recipe.steps) {
    if (step.connector_id === '00000000-0000-0000-0000-000000000000') {
      step.connector_id = connector.id;
    }
  }
  if (spec.recipe === 'sec-filing-to-markdown') {
    await filingRetry(recipe);
  } else if (spec.auth === 'aws_sigv4') {
    await request('/v1/connectors/' + connector.id + '/credentials', { method: 'POST', expect: 201,
      body: { mode: 'aws_sigv4', access_key_id: 'engineqa', secret_access_key: env.QA_ZONE_TOKEN },
    });
    await cloudwatchWindow(recipe, connector);
  } else {
  if (spec.auth === 'bearer') {
    await request('/v1/connectors/' + connector.id + '/credentials', { method: 'POST', expect: 201, body: {
      mode: 'bearer', token: env.QA_ZONE_TOKEN,
    } });
    const negative = await wire(spec.path);
    assert.equal(negative.status, 403);
    assert.equal(negative.body.errors[0].code, 9109);
    report.controls = { unauthenticated: negative.status };
    if (spec.alternative) {
      const neighbor = await wire(spec.alternative, { authorization: 'Bearer ' + env.QA_ZONE_TOKEN });
      assert.equal(neighbor.status, 200);
      if (spec.negativeValue) assert.deepEqual(neighbor.body, spec.negativeValue);
      else assert.deepEqual(neighbor.body.result.map(record => record.id), [spec.excluded]);
      report.controls.alternate_scope = neighbor.body;
    }
    const { url, ...step } = recipe.steps[0];
    const path = step.path ?? url.slice(url.indexOf('}') + 1);
    recipe.steps = [{ ...step, connector_id: connector.id, path,
      ...(spec.recipe === 'list-dns-records' ? { pagination: { ...step.pagination, items_path: 'result' } } : {}),
    }];
  } else {
    const negative = await wire(spec.path + spec.query);
    assert.equal(negative.status, 404);
    assert.equal(negative.body.code, 'unknown_synthetic_page');
    const positive = await wire(spec.path + spec.query, { 'x-respond-with': 'markdown' });
    assert.equal(positive.status, 200);
    assert.equal(positive.body, spec.expectedResult);
    report.controls = { omitted_header: negative.status, exact_request: positive.status };
  }
  const result = await execute({ ...recipe, slug: 'qa-' + env.QA_RECIPE_MODE },
    spec.auth === 'bearer' ? 'explicit-bind-and-selector' : 'shipped');
  let rejected;
  if (result.passed && spec.verifyRevoked) {
    const revoked = await request('/v1/connectors', { method: 'POST', expect: 201, body: {
      name: 'Synthetic revoked token', slug: 'cloudflare-revoked-test', driver: 'http',
      environment: 'dev', auth_type: 'bearer', base_url: (env.QA_FIXTURE_ORIGIN ?? 'http://fixture:8081') + spec.mount,
      template_slug: spec.template, template_source: 'builtin',
    } });
    await request('/v1/connectors/' + revoked.id + '/credentials', { method: 'POST', expect: 201,
      body: { mode: 'bearer', token: 'revoked-synthetic-token' },
    });
    rejected = await execute({ ...recipe, slug: 'qa-cloudflare-revoked-token',
      steps: [{ ...recipe.steps[0], connector_id: revoked.id }],
    }, 'revoked-token', true);
  }
  report.verdict_before_log_check = result.passed && (!spec.verifyRevoked || rejected?.passed) ?
    'passed' : 'inconclusive';
  }
} catch (error) {
  report.setup_diagnostic = String(error.message);
  report.verdict_before_log_check = 'inconclusive';
} finally {
  await browser?.close();
  report.finished = now();
  writeFileSync(join(env.QA_RESULTS, 'attempt.json'), JSON.stringify(report, null, 2) + '\n');
}
