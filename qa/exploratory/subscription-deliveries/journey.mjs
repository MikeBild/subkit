import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const removalMode = env.QA_OUTBOUND_REMOVAL === '1';
const roundTwo = env.QA_PACKAGE19_ROUND === '2';
const roundThree = env.QA_PACKAGE19_ROUND === '3';
const audited = removalMode || roundTwo || roundThree;
const startedAt = new Date().toISOString();
const operations = [];
const report = {
  release: env.QA_RELEASE_TAG, engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA, machine_sha256: env.QA_FIRST_MACHINE_SHA,
  cli: [], http: [], receiver: [], cases: [],
};
let key;
const get = async path => {
  const response = await call(path);
  report.http.push({ method: 'GET', path, status: response.status });
  return ensure(response, 200, path);
};
async function call(path, { method = 'GET', body, state, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(state ? { 'x-subkit-csrf': state.csrf } : credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const result = state ? await state.page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) })
    .then(async response => ({ status: response.status, data: await response.json().catch(() => null) }));
  if (audited && path !== '/health') operations.push({ method, path: path.split('?')[0], status: result.status });
  return result;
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
        expression: 'return { result_markdown: "## Subscription fixture result\\n" + input.input.marker, marker: input.input.marker };' },
      { kind: 'transform', id: 'controlled-failure', language: 'javascript',
        expression: 'if (input.input.fail) throw new Error("SUBSCRIPTION_FIXTURE_FAILURE"); return input.scope["known-output"].data;' },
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


const redact = value => String(value).replace(/wf_live_[\w-]+/g, '[redacted]');
function cli(...args) {
  const result = spawnSync(env.QA_FIRST_CLI, args, { encoding: 'utf8', timeout: 15000, env: {
    PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE, SUBKIT_API_KEY: key,
    NO_COLOR: '1', NO_UPDATE_CHECK: '1',
  } });
  const visibleArgs = args.map((arg, i) => args[i - 1] === '--secret' ? '[fixture secret omitted]' : arg);
  report.cli.push({ args: visibleArgs, exit: result.status, stdout: redact(result.stdout), stderr: redact(result.stderr) });
  assert.equal(result.status, 0, visibleArgs.join(' '));
  return result.stdout.trim();
}
function jsonCli(...args) { return JSON.parse(cli(...args)); }
async function until(description, test) {
  const deadline = Date.now() + 25000;
  do {
    const result = await test();
    if (result) return result;
    await pause(300);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + description);
}
const path = id => '/v1/subscriptions/' + id;
const history = async id => (await get(path(id) + '/deliveries')).items;
const create = url => jsonCli('subscriptions', 'create', '--event-pattern', 'execution.succeeded',
  '--target-url', url, '--secret', randomBytes(24).toString('hex'));
const received = (name, id) => report.receiver.filter(row => row.name === name && row.body.data?.execution_id === id);
const byID = (rows, id) => rows.find(row => row.id === id);

function receiver(name, statusFor, verify) {
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      const body = JSON.parse(bytes);
      const status = statusFor(body);
      report.receiver.push({ name, method: req.method, path: req.url, status,
        at: new Date().toISOString(), webhook_id: req.headers['webhook-id'],
        signature_present: Boolean(req.headers['webhook-signature']),
        ...(verify ? { signatures: verify(req.headers, bytes) } : {}),
        sha256: createHash('sha256').update(bytes).digest('hex'), body });
      res.writeHead(status).end(status === 503 ? 'synthetic receiver temporarily unavailable' : undefined);
    } catch { res.writeHead(400).end(); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port + '/events',
      close: () => new Promise(done => server.close(done)),
    }));
  });
}

async function check(id, persona, exercise) {
  const goal = { id, persona, result: 'unverified' };
  report.cases.push(goal);
  try {
    await exercise(goal);
    goal.result = 'passed';
  } catch (error) {
    if (audited) goal.result = 'failed';
    goal.diagnostic = redact(error.message).slice(0, 2200);
    process.exitCode = 1;
  }
}
async function replay(fixture, goal) {
  let rejectedExecution;
  let restored = false;
  const sink = await receiver('on-call', body => !restored && (rejectedExecution === undefined || body.data?.execution_id === rejectedExecution) ? 503 : 204);
  let sub;
  try {
    sub = create(sink.url);
    goal.subscription = sub;
    const failure = await run(fixture, 'temporarily-unavailable', false);
    rejectedExecution = failure.id;
    const sibling = await run(fixture, 'healthy-sibling', false);
    goal.executions = { failure, sibling };
    const failedRequest = (await until('actual 503', () => received('on-call', failure.id)[0]));
    const siblingRequest = (await until('successful sibling', () => received('on-call', sibling.id)[0]));
    assert.equal(failedRequest.status, 503);
    assert.equal(siblingRequest.status, 204);
    await until('both stored delivery attempts', async () => {
      const rows = await history(sub.id);
      return rows.length === 2 && rows.some(row => row.response_code === 503) && rows.some(row => row.response_code === 204);
    });
    goal.before = await history(sub.id);
    const cliRows = jsonCli('subscriptions', 'deliveries', sub.id, '--json');
    const selected = cliRows.find(row => row.response_code === 503 && row.status === 'retrying');
    const untouched = goal.before.find(row => row.response_code === 204);
    assert.deepEqual(selected, goal.before.find(row => row.response_code === 503));
    assert.equal(untouched.status, 'success');
    goal.selected = selected.id;
    goal.siblingDelivery = untouched.id;
    restored = true;
    assert.equal(cli('subscriptions', 'replay', sub.id, selected.id), 'replayed');
    const replayed = await until('selected replay received', () => received('on-call', failure.id).find(row => row.body.replay === true));
    assert.equal(replayed.status, 204);
    assert.equal(replayed.body.type, failedRequest.body.type);
    assert.equal(replayed.body.original_delivery_id, selected.id);
    assert.deepEqual(replayed.body.data, failedRequest.body.data);
    assert.equal(replayed.body.data.execution_id, failure.id);
    assert.equal(replayed.body.data.workflow_id, fixture.id);
    assert.notEqual(replayed.webhook_id, failedRequest.webhook_id);
    goal.after = await until('replay recorded', async () => {
      const rows = await history(sub.id);
      return rows.some(row => row.event_id === selected.event_id && row.status === 'success') && rows;
    });
    assert.deepEqual(byID(goal.after, selected.id), selected);
    assert.deepEqual(byID(goal.after, untouched.id), untouched);
    assert.equal(goal.after.length, 3);
    assert.equal(received('on-call', failure.id).length, 2);
    assert.equal(received('on-call', sibling.id).length, 1);
  } finally {
    if (sub) cli('subscriptions', 'patch', sub.id, '--active', 'false');
    await sink.close();
  }
}

async function retarget(fixture, goal) {
  const sinks = [];
  const subscriptions = [];
  try {
    for (const name of ['previous', 'replacement', 'independent']) sinks.push(await receiver(name, () => 204));
    const [previous, replacement, independent] = sinks;
    const selected = create(previous.url);
    subscriptions.push(selected);
    const sibling = create(independent.url);
    subscriptions.push(sibling);
    const beforeRun = await run(fixture, 'before-active-switch', false);
    goal.beforeRun = beforeRun;
    const original = await until('old destination receives original', () => received('previous', beforeRun.id)[0]);
    const siblingOriginal = await until('independent subscriber receives original', () => received('independent', beforeRun.id)[0]);
    assert.deepEqual(original.body.data, siblingOriginal.body.data);
    goal.before = await until('initial delivery history', async () => {
      const rows = { selected: await history(selected.id), sibling: await history(sibling.id) };
      return rows.selected.length === 1 && rows.sibling.length === 1 && rows;
    });
    goal.patched = jsonCli('subscriptions', 'patch', selected.id, '--target-url', replacement.url);
    const fresh = await get(path(selected.id));
    assert.equal(fresh.active, true);
    assert.equal(fresh.event_pattern, selected.event_pattern);
    assert.equal(fresh.target_url, replacement.url);
    goal.siblingBefore = await get(path(sibling.id));
    const afterRun = await run(fixture, 'after-active-switch', false);
    goal.afterRun = afterRun;
    const next = await until('replacement receives fresh event', () => received('replacement', afterRun.id)[0]);
    const independentNext = await until('independent subscriber receives fresh event', () => received('independent', afterRun.id)[0]);
    assert.deepEqual(next.body.data, independentNext.body.data);
    assert.equal(next.body.data.execution_id, afterRun.id);
    assert.equal(next.body.data.workflow_id, fixture.id);
    goal.after = await until('new delivery history', async () => {
      const rows = { selected: await history(selected.id), sibling: await history(sibling.id) };
      return rows.selected.length === 2 && rows.sibling.length === 2 && rows;
    });
    assert.deepEqual(await get(path(sibling.id)), goal.siblingBefore);
    for (const [which, oldUrl, newUrl] of [['selected', previous.url, replacement.url],
      ['sibling', independent.url, independent.url]]) {
      const [oldRow] = goal.before[which];
      const newRow = goal.after[which].find(row => row.id !== oldRow.id);
      assert.deepEqual(byID(goal.after[which], oldRow.id), oldRow);
      assert.equal(oldRow.target_url, oldUrl);
      assert.equal(newRow.target_url, newUrl);
      assert.equal(newRow.status, 'success');
    }
    assert.deepEqual(['previous', 'replacement', 'independent'].map(name =>
      [received(name, beforeRun.id).length, received(name, afterRun.id).length]), [[1, 0], [0, 1], [1, 1]]);
  } finally {
    for (const sub of subscriptions) cli('subscriptions', 'patch', sub.id, '--active', 'false');
    await Promise.all(sinks.map(sink => sink.close()));
  }
}

async function removeSubscription(fixture, goal) {
  goal.contract = 'packages/cli-core/src/engine-api/openapi.json:1';
  goal.expected = 'CLI deletes the selected active subscription. HTTP GET returns 404 not_found. New events reach only the sibling receiver.';
  const removed = await receiver('removed', () => 204);
  const sibling = await receiver('sibling', () => 204);
  try {
    const selected = create(removed.url);
    const retained = create(sibling.url);
    operations.push(...[selected, retained].map(() => ({ method: 'POST', path: '/v1/subscriptions', status: 201 })));
    goal.subscriptions = { removed: selected.id, sibling: retained.id };
    assert.equal((await get(path(selected.id))).active, true);
    assert.equal((await get(path(retained.id))).active, true);
    const before = await run(fixture, 'before-subscription-delete', false);
    goal.executions = [before.id];
    await until('both receivers observe the initial event', () =>
      received('removed', before.id).length && received('sibling', before.id).length);
    goal.deletion = cli('subscriptions', 'delete', selected.id);
    operations.push({ method: 'DELETE', path: path(selected.id), status: 200 });
    const missing = await call(path(selected.id));
    goal.removedReadback = { status: missing.status, code: missing.data?.code };
    const after = await run(fixture, 'after-subscription-delete', false);
    goal.executions.push(after.id);
    const barrier = await run(fixture, 'after-subscription-delete-control', false);
    goal.executions.push(barrier.id);
    goal.siblingHistory = await until('sibling confirms both later deliveries', async () => {
      const rows = await history(retained.id);
      return rows.length >= 3 && rows.every(row => row.status === 'success') && rows;
    });
    assert.equal(goal.deletion, 'deleted');
    assert.deepEqual(goal.removedReadback, { status: 404, code: 'not_found' });
    assert.equal(goal.siblingHistory.length, 3);
    assert.deepEqual(goal.executions.map(id => received('removed', id).length), [1, 0, 0]);
    assert.deepEqual(goal.executions.map(id => received('sibling', id).length), [1, 1, 1]);
    assert.deepEqual(report.receiver.filter(row => row.name === 'removed').map(row => row.body.data?.execution_id), [before.id]);
  } finally {
    await Promise.all([removed.close(), sibling.close()]);
  }
}

async function pauseSubscription(fixture, goal) {
  goal.contract = 'packages/cli-core/src/engine-api/openapi.json:1; apps/engine/src/knowledge/seeds/subkit-cli.md:191';
  goal.expected = 'CLI pause suppresses new deliveries for that subscription. Resuming restores future delivery without replaying the paused event.';
  const target = await receiver('paused', () => 204);
  const sibling = await receiver('pause-control', () => 204);
  try {
    const selected = create(target.url);
    const control = create(sibling.url);
    operations.push(...[selected, control].map(() => ({ method: 'POST', path: '/v1/subscriptions', status: 201 })));
    goal.subscription = selected.id;
    goal.executions = [];
    async function deliver(marker, count, targetCount) {
      const execution = await run(fixture, marker, false);
      goal.executions.push(execution.id);
      await until('control receiver and persisted history agree', async () => {
        const rows = await history(control.id);
        return rows.length >= count && received('pause-control', execution.id).length > 0
          && rows.every(row => row.status === 'success');
      });
      if (targetCount) await until('active target receives event', () => received('paused', execution.id).length > 0);
      return execution.id;
    }
    const before = await deliver('before-pause', 1, true);
    async function active(value) {
      const receipt = jsonCli('subscriptions', 'patch', selected.id, '--active', String(value));
      operations.push({ method: 'PATCH', path: path(selected.id), status: 200 });
      const fresh = await get(path(selected.id));
      goal.states ??= [];
      goal.states.push({ requested: value, cli: receipt.active, http: fresh.active });
      assert.equal(receipt.active, value);
      assert.equal(fresh.active, value);
    }
    await active(false);
    const paused = await deliver('while-paused', 2, false);
    goal.pausedHistory = await history(selected.id);
    await active(true);
    const resumed = await deliver('after-resume', 3, true);
    goal.resumedHistory = await until('resumed attempt persisted', async () => {
      const rows = await history(selected.id);
      return rows.length >= 2 && rows.every(row => row.status === 'success') && rows;
    });
    assert.equal(goal.pausedHistory.length, 1);
    assert.equal(goal.resumedHistory.length, 2);
    assert.deepEqual([before, paused, resumed].map(id => received('paused', id).length), [1, 0, 1]);
    assert.deepEqual([before, paused, resumed].map(id => received('pause-control', id).length), [1, 1, 1]);
    await active(false);
    ensure(await call(path(control.id), { method: 'PATCH', body: { active: false } }), 200, 'stop the control receiver');
  } finally {
    await Promise.all([target.close(), sibling.close()]);
  }
}

async function rotateSubscription(fixture, goal) {
  goal.contract = 'packages/cli-core/src/engine-api/openapi.json:1; Standard Webhooks specification: signature rotation';
  goal.expected = 'The receiver independently verifies just the current signing key, both keys during overlap, and just the promoted key afterward.';
  const current = randomBytes(32).toString('hex');
  const next = randomBytes(32).toString('hex');
  const sink = await receiver('rotation', () => 204, (headers, bytes) => {
    const tokens = (headers['webhook-signature'] ?? '').split(/\s+/).filter(Boolean);
    const signed = Buffer.concat([Buffer.from(headers['webhook-id'] + '.' + headers['webhook-timestamp'] + '.'), bytes]);
    const matches = secret => tokens.includes('v1,' + createHmac('sha256', secret).update(signed).digest('base64'));
    return { count: tokens.length, current: matches(current), next: matches(next) };
  });
  try {
    const sub = ensure(await call('/v1/subscriptions', { method: 'POST', body: {
      event_pattern: 'execution.succeeded', target_url: sink.url, secret: current,
    }}), 201, 'create rotating subscription');
    goal.subscription = sub.id;
    goal.executions = [];
    goal.signatures = [];
    goal.patches = [];
    async function event(marker, count) {
      const execution = await run(fixture, marker, false);
      goal.executions.push(execution.id);
      const delivered = await until('receiver proves observed signature', () => received('rotation', execution.id)[0]);
      goal.signatures.push(delivered.signatures);
      await until('delivery history persists rotation event', async () => {
        const rows = await history(sub.id);
        return rows.length >= count && rows.every(row => row.status === 'success');
      });
    }
    async function patch(body) {
      const updated = ensure(await call(path(sub.id), { method: 'PATCH', body }), 200, 'update signing key');
      goal.patches.push({ active: updated.active, target: updated.target_url });
      assert.equal(updated.active, true);
      assert.equal(updated.target_url, sink.url);
    }
    await event('before-rotation', 1);
    await patch({ rotating_secret: next });
    await event('during-rotation', 2);
    await patch({ secret: next, rotating_secret: null });
    await event('after-rotation', 3);
    assert.deepEqual(goal.signatures, [
      { count: 1, current: true, next: false },
      { count: 2, current: true, next: true },
      { count: 1, current: false, next: true },
    ]);
    assert.equal(report.receiver.filter(row => row.name === 'rotation').length, 3);
  } finally {
    await sink.close();
  }
}

async function pageDeliveries(fixture, goal) {
  goal.contract = 'apps/engine/src/knowledge/seeds/rest-api.md:307; packages/cli-core/src/engine-api/openapi.json:1';
  goal.expected = 'The signed CLI lists delivery history newest first. Pages of size two cover three deliveries exactly once, and the page after the end is empty.';
  const sink = await receiver('delivery-history', () => 204);
  try {
    const subscription = create(sink.url);
    operations.push({ method: 'POST', path: '/v1/subscriptions', status: 201 });
    goal.executions = [];
    const route = path(subscription.id) + '/deliveries';
    for (let index = 1; index <= 3; index++) {
      const observed = await run(fixture, 'history-event-' + index, false);
      goal.executions.push(observed.id);
      await until('receiver and history confirm event ' + index, async () => {
        const rows = await history(subscription.id);
        return rows.length >= index && received('delivery-history', observed.id).length > 0
          && rows.every(row => row.status === 'success');
      });
    }
    goal.httpHistory = (await get(route)).items;
    goal.cliPages = [];
    for (const offset of [0, 2, 3]) {
      const rows = jsonCli('subscriptions', 'deliveries', subscription.id, '--limit', '2', '--offset', String(offset), '--json');
      operations.push({ method: 'GET', path: route, status: 200 });
      goal.cliPages.push(rows);
    }
    const orderedReceiver = report.receiver.filter(row => row.name === 'delivery-history');
    assert.equal(orderedReceiver.length, 3);
    assert.deepEqual(orderedReceiver.map(row => row.body.data.execution_id), goal.executions);
    assert.deepEqual(goal.cliPages.map(rows => rows.length), [2, 1, 0]);
    assert.deepEqual(goal.cliPages.flat(), goal.httpHistory);
    assert.equal(new Set(goal.cliPages.flat().map(row => row.id)).size, 3);
    for (let index = 1; index < goal.httpHistory.length; index++) {
      assert.ok(goal.httpHistory[index - 1].created_at > goal.httpHistory[index].created_at);
    }
    const receipt = await call(path(subscription.id), { method: 'PATCH', body: { active: false } });
    ensure(receipt, 200, 'stop history fixture');
  } finally {
    await sink.close();
  }
}

async function exerciseChat(state, goal, strict) {
  goal.contract = 'Google Chat spaces.messages.create REST reference: requestId and messageReplyOption';
  goal.expected = strict
    ? 'A strict reply to a missing thread returns provider 404 NOT_FOUND, produces a failed Engine execution, and creates no message. A reply to a known thread succeeds.'
    : 'Two product executions send the same Google Chat requestId and receive the original message resource, with exactly one message persisted.';
  goal.expected_execution_count = 2;
  goal.executions = [];
  goal.refused = [];
  goal.readbacks = [];
  const requests = [];
  const messages = [];
  const byRequestId = new Map();
  const auth = 'Bearer ' + randomBytes(24).toString('hex');
  const space = 'spaces/QA-SPACE';
  const existing = space + '/threads/QA-EXISTING';
  const missing = space + '/threads/QA-REMOVED';
  const provider = createServer(async (req, res) => {
    const requestUrl = new URL(req.url, 'http://fixture');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks)); } catch { body = null; }
    const authenticated = req.headers.authorization === auth;
    const requestId = requestUrl.searchParams.get('requestId');
    const option = requestUrl.searchParams.get('messageReplyOption');
    const row = { method: req.method, path: requestUrl.pathname, authenticated, requestId, option, body };
    requests.push(row);
    function reply(status, data) {
      row.status = status;
      row.resource = data.name;
      row.reason = data.error?.status;
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    }
    if (!authenticated) return reply(401, { error: { code: 401, status: 'UNAUTHENTICATED' } });
    if (req.method !== 'POST' || requestUrl.pathname !== '/v1/' + space + '/messages' || !body?.text) {
      return reply(400, { error: { code: 400, status: 'INVALID_ARGUMENT' } });
    }
    if (option === 'REPLY_MESSAGE_OR_FAIL' && body.thread?.name !== existing) {
      return reply(404, { error: { code: 404, status: 'NOT_FOUND', message: 'Thread not found' } });
    }
    if (requestId && byRequestId.has(requestId)) return reply(200, byRequestId.get(requestId));
    const message = { name: space + '/messages/QA-' + (messages.length + 1), text: body.text,
      thread: { name: body.thread?.name ?? space + '/threads/QA-NEW-' + (messages.length + 1) } };
    messages.push(message);
    if (requestId) byRequestId.set(requestId, message);
    return reply(200, message);
  });
  await new Promise((resolve, reject) => {
    provider.once('error', reject);
    provider.listen(0, '127.0.0.1', resolve);
  });
  try {
    const slug = strict ? 'google-chat-strict-reply' : 'google-chat-request-id';
    const connector = ensure(await call('/v1/connectors', { method: 'POST', body: {
      name: slug, slug, driver: 'http', template_slug: 'google-chat', template_source: 'builtin',
      auth_type: 'bearer', environment: 'dev', base_url: 'http://127.0.0.1:' + provider.address().port + '/v1',
    }}), 201, 'bind the released Google Chat template');
    ensure(await call('/v1/connectors/' + connector.id + '/credentials', { method: 'POST',
      body: { mode: 'bearer', token: auth.slice(7) } }), 201, 'set synthetic Google Chat bearer');
    async function send(suffix, query, body, expectedStatus) {
      const definition = { name: slug + '-' + suffix, slug: slug + '-' + suffix, steps: [{
        id: 'send', kind: 'request', method: 'POST', connector_id: connector.id, path: '/' + space + '/messages',
        query, headers: { 'Content-Type': 'application/json' }, body,
        boundary: { variables: {}, max_body_bytes: 4096, max_calls: 1 },
      }] };
      const draft = ensure(await call('/v1/workflows/drafts', { method: 'POST', body: { definition } }), 201, 'save Chat workflow');
      const wf = '/v1/workflows/' + draft.workflow_id;
      const preview = await get(wf + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
      const authority = ensure(await call(wf + '/execution-authorities', { state, method: 'POST', body: {
        workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
        execution_environment: 'dev', valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
        max_runs: strict ? 1 : 2, activation: { expected_current_version_id: null },
      }}), 201, 'approve Chat workflow');
      async function execute() {
        const accepted = ensure(await call('/v1/executions', { method: 'POST', body: {
          source: 'saved', workflow_id: draft.workflow_id, input: {}, execution_authority_id: authority.id,
        }}), 200, 'run Chat workflow');
        const id = accepted.execution_id;
        goal.executions.push(id);
        if (expectedStatus === 'failed') goal.refused.push(id);
        const reopened = await detail(id);
        const steps = (await get('/v1/executions/' + id + '/steps')).items;
        const checked = { id, status: reopened.status, error: reopened.error,
          steps: steps.map(({ status, output_preview, error }) => ({ status, output_preview, error })) };
        goal.readbacks.push(checked);
        assert.equal(reopened.status, expectedStatus);
        assert.equal(steps.length, 1);
        assert.equal(steps[0].status, expectedStatus);
        return checked;
      }
      return execute;
    }
    const text = 'Grüße aus Zürich · 東京 · 👩🏽‍💻';
    if (strict) {
      const option = { messageReplyOption: 'REPLY_MESSAGE_OR_FAIL' };
      await (await send('missing', option, { text, thread: { name: missing } }, 'failed'))();
      goal.afterRefusal = { messages: messages.length, requests: requests.length };
      await (await send('existing', option, { text, thread: { name: existing } }, 'succeeded'))();
      assert.deepEqual(goal.afterRefusal, { messages: 0, requests: 1 });
      assert.deepEqual(requests.map(row => [row.option, row.status, row.reason]), [
        ['REPLY_MESSAGE_OR_FAIL', 404, 'NOT_FOUND'], ['REPLY_MESSAGE_OR_FAIL', 200, undefined],
      ]);
      assert.match(JSON.stringify(goal.readbacks[0]), /http_4xx|http 404/i);
      assert.equal(messages[0].thread.name, existing);
    } else {
      const requestId = crypto.randomUUID();
      const execute = await send('retry', { requestId }, { text }, 'succeeded');
      const first = await execute();
      const second = await execute();
      assert.notEqual(first.id, second.id);
      assert.deepEqual(requests.map(row => row.requestId), [requestId, requestId]);
      assert.deepEqual(requests.map(row => row.resource), [messages[0].name, messages[0].name]);
      for (const readback of [first, second]) assert.ok(JSON.stringify(readback.steps).includes(messages[0].name));
    }
    assert.deepEqual(requests.map(row => row.authenticated), [true, true]);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].text, text);
  } finally {
    goal.provider = { requests, messages };
    await new Promise(resolve => provider.close(resolve));
  }
}

try {
  assert.equal((await get('/health')).version, subjectEngineVersion(env));
  const boot = ensure(await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.QA_FIRST_BOOTSTRAP, admin_email: 'subscription-qa@example.test',
    tenant_name: 'Synthetic outbound delivery QA', llm_provider: 'mock', llm_api_key: 'mock',
  } }), 200, 'bootstrap');
  const setting = await call('/v1/settings/egress.mode', {
    method: 'PUT', credential: boot.api_key, body: { value: 'permissive' },
  });
  report.http.push({ method: 'PUT', path: '/v1/settings/egress.mode', status: setting.status });
  ensure(setting, 200, 'documented self-hosted loopback setting');
  key = ensure(await call('/v1/identity/api-keys', { method: 'POST', credential: boot.api_key, body: {
    owner_kind: 'user', owner_id: boot.user_id, name: 'Synthetic outbound subscription operator',
  } }), 201, 'operator key').plaintext_key;
  const { chromium } = await import(env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright');
  const browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE || '/usr/bin/chromium' });
  try {
    const state = await signIn(browser);
    const fixture = await makeWorkflow('Outbound delivery fixture', 'outbound-delivery-fixture', state);
    report.workflow = fixture;
    if (roundThree) {
      await check('integration-outbound-page-newest-deliveries-without-gaps', 'Subscription maintainer',
        goal => pageDeliveries(fixture, goal));
      await check('integration-google-chat-retry-request-id-keeps-one-message', 'Google Chat integration maintainer',
        goal => exerciseChat(state, goal, false));
      await check('integration-google-chat-strict-reply-fails-without-new-thread', 'Google Chat integration maintainer',
        goal => exerciseChat(state, goal, true));
    } else if (roundTwo) {
      await check('integration-outbound-pause-and-resume-without-backfill', 'Integration maintainer',
        goal => pauseSubscription(fixture, goal));
      await check('integration-outbound-overlap-signing-key-rotation', 'Integration maintainer',
        goal => rotateSubscription(fixture, goal));
    } else if (removalMode) {
      await check('integration-outbound-delete-ends-delivery-keeps-sibling', 'Integration maintainer',
        goal => removeSubscription(fixture, goal));
    } else {
      await check('on-call-replay-selected-failed-outbound-delivery', 'On-call operator', goal => replay(fixture, goal));
      await check('maintainer-route-future-events-after-active-subscription-retarget', 'Integration maintainer', goal => retarget(fixture, goal));
    }
  } finally {
    await browser.close();
  }
} catch (error) {
  report.error = redact(error.message).slice(0, 2200);
  process.exitCode = 1;
} finally {
  if (audited) report.log_window = { from: startedAt, to: new Date().toISOString(), operations };
  writeFileSync(env.QA_FIRST_OUTPUT + '/observations.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ error: report.error, cases: report.cases.map(({ id, result, diagnostic }) => ({ id, result, diagnostic })) }));
}
