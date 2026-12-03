import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_PID: pid, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-maintenance-[a-z0-9]+$/);
const keyPath = join(runtime, 'operator-key');
const logPath = join(runtime, 'engine.private.log');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const record = data => appendFileSync(join(output, 'runtime.jsonl'),
  JSON.stringify({...data, at: new Date().toISOString()}) + '\n');
const fixture = Buffer.from('Operating stock summary: 42 sealed cartons.\n');
let key;

async function http(path, {auth = false, body, method} = {}) {
  const resp = await fetch(base + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {connection: 'close', ...(auth && {authorization: 'Bearer ' + key}), ...(body !== undefined && {'content-type': 'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(14000),
  });
  return {status: resp.status, cache: resp.headers.get('cache-control'),
    retry: resp.headers.get('retry-after'), body: await resp.json().catch(() => ({}))};
}

function subkit(...args) {
  return execFileSync(cli, args, {
    env: {...process.env, HOME: join(runtime, 'home'), SUBKIT_ENGINE_URL: base,
      SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1'},
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000,
  });
}

function goal(id, expected, actual, passed) {
  record({event: 'goal', id, expected, actual, status: passed ? 'passed' : 'inconclusive'});
}

async function exercise(label, execute) {
  try {
    await execute();
  } catch (error) {
    record({event: 'interrupted', label, kind: error.name, code: error.code ?? null});
  }
}

function logs() {
  return readFileSync(logPath, 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

async function logWindow() {
  const markerPath = '/v1/settings/log.level';
  const start = Date.now();
  for (let round = 0; round < 5; round++) {
    const receipts = await Promise.all(Array.from({length: 12}, () => http(markerPath, {auth: true})));
    assert.ok(receipts.every(receipt => receipt.status === 200));
  }
  const query = (since, limit) => http('/v1/diagnostics/logs?' +
    new URLSearchParams({since: String(since), limit: String(limit),
      module: 'http', action: 'request.started', level: 'info'}), {auth: true});
  const full = await query(start, 1000);
  assert.equal(full.status, 200);
  const counts = new Map();
  for (const row of full.body.entries.filter(item => item.fields.path === markerPath)) {
    counts.set(row.ts, (counts.get(row.ts) ?? 0) + 1);
  }
  const boundary = [...counts].find(([, count]) => count > 1);
  if (!boundary) {
    record({event: 'inconclusive', label: 'Log delivery did not produce equal-timestamp records'});
    return;
  }
  const [timestamp, matching] = boundary;
  const page = await query(timestamp, 1);
  const pageResultCursor = page.body.next_since_ms;
  const next = await query(page.body.next_since_ms, 1000);
  const isAtBoundary = row => row.ts === timestamp && row.fields.path === markerPath;
  const count = entries => entries.filter(isAtBoundary).length;
  const firstCount = count(page.body.entries);
  const nextCount = count(next.body.entries);
  const processRows = logs().filter(event => Date.parse(event.ts) === timestamp &&
    event.path === markerPath && event.action === 'request.started' && event.level === 'info')
    .map(({ts, level, module, action, path}) => ({ts, level, module, action, path}));
  const processCount = processRows.length;
  for (const row of processRows) appendFileSync(join(output, 'boundary-process-events.jsonl'), JSON.stringify(row) + '\n');
  const processTotal = logs().filter(event => Date.parse(event.ts) >= start &&
    event.path === markerPath && event.action === 'request.started' && event.level === 'info').length;
  const fullTotal = [...counts.values()].reduce((total, item) => total + item, 0);
  const actual = {timestamp, matching, processCount, processTotal, fullTotal, firstCount, nextCount,
    nextSince: page.body.next_since_ms, pageStatuses: [full.status, page.status, next.status],
    stableFilters: [full.body, page.body, next.body].every(batch =>
      batch.entries.every(item => item.level === 'info' && item.module === 'http' && item.action === 'request.started'))};
  const candidate = firstCount + nextCount !== matching && processTotal === 60 && fullTotal === 60 &&
    firstCount === 1 && actual.stableFilters && actual.pageStatuses.every(status => status === 200);
  record({event: 'goal', id: 'operator-export-only-matching-runtime-log-window',
    expected: 'Following the returned cursor exports every matching retained entry, including entries with an equal timestamp.',
    actual, status: candidate ? 'finding_candidate' :
      (firstCount + nextCount === matching && processTotal === fullTotal ? 'passed' : 'inconclusive')});
  if (candidate && process.env.QA_OPERATOR_CAPTURE) {
    const {chromium} = await import('playwright');
    const browser = await chromium.launch({executablePath: '/usr/bin/chromium', args: ['--no-sandbox']});
    try {
      const page = await browser.newPage({viewport: {width: 1300, height: 850},
        extraHTTPHeaders: {authorization: 'Bearer ' + key}});
      const path = '/v1/diagnostics/logs?' + new URLSearchParams({since: String(timestamp), limit: '1',
        module: 'http', action: 'request.started', level: 'info'});
      const response = await page.goto(base + path);
      assert.equal(response.status(), 200);
      assert.equal((await response.json()).next_since_ms, pageResultCursor);
      await page.screenshot({path: join(output, 'cursor-page.png')});
    } finally {
      await browser.close();
    }
  }
}

async function refuseStorageRoot() {
  const path = '/v1/settings/storage.filesystem.root';
  const before = await http(path, {auth: true});
  const attempted = join(runtime, 'wrong-root');
  const refused = await http(path, {auth: true, method: 'PUT', body: {value: attempted}});
  const after = await http(path, {auth: true});
  const filename = join(runtime, 'after-refusal.txt');
  writeFileSync(filename, fixture);
  const {id} = JSON.parse(subkit('files', 'upload', filename, '--json'));
  assert.match(id, /^fid_[a-f0-9-]{36}$/);
  const saved = hash(subkit('files', 'download', id, '--output', '-'));
  const root = join(runtime, 'objects');
  const matches = readdirSync(root, {recursive: true, withFileTypes: true}).filter(entry => entry.isFile())
    .filter(entry => hash(readFileSync(join(entry.parentPath, entry.name))) === hash(fixture)).length;
  const actual = {before: before.status, after: after.status, refused: refused.status,
    refusalCode: refused.body.code, retainedRoot: before.body.value === root && after.body.value === root,
    diskMatches: matches, fileHashMatches: saved === hash(fixture)};
  goal('operator-reject-live-storage-root-change-without-moving-objects',
    'The normal Settings API refuses edits to the bootstrap storage binding, and a later upload still lands in the original root.',
    actual, before.status === 200 && after.status === 200 && refused.status >= 400 &&
      refused.status < 500 && actual.retainedRoot && matches === 1 && actual.fileHashMatches);
  writeFileSync(join(runtime, 'upload.json'), JSON.stringify({id, saved, pid}), {mode: 0o600});
}

if (process.argv[2] === 'before-restart') {
  const local = await fetch(base + '/v1/identity/local-session', {
    method: 'POST',
    headers: {'content-type': 'application/json',
      'x-subkit-launch-secret': readFileSync('launch-secret', 'utf8').trim()},
    body: JSON.stringify({device_id: 'c9e07787-1ad5-44f4-b6a3-8a46e4cc9a20',
      device_label: 'QA operator launch', owner: {name: 'QA Workspace Owner'}}),
  });
  assert.equal(local.status, 200);
  const installation = (await local.json()).installation_id;
  const cookie = local.headers.getSetCookie()[0].split(';', 1)[0];
  const session = async (path, body, csrf) => {
    const response = await fetch(base + '/cockpit/i/' + installation + '/api' + path, {
      method: body ? 'POST' : 'GET',
      headers: {cookie, origin: base, 'content-type': 'application/json', ...(csrf && {'x-subkit-csrf': csrf})},
      body: body && JSON.stringify(body),
    });
    assert.ok(response.ok, 'Local operator session HTTP ' + response.status);
    return response.json();
  };
  const {csrf_token: csrf} = await session('/v1/cockpit/bootstrap');
  const who = await session('/v1/identity/whoami');
  key = (await session('/v1/identity/api-keys',
    {name: 'QA operator key', owner_kind: 'user', owner_id: who.id}, csrf)).plaintext_key;
  assert.ok(key);
  writeFileSync(keyPath, key, {mode: 0o600});
  await exercise('diagnostic log window', logWindow);
  if (!process.env.QA_OPERATOR_LOG_ONLY) await exercise('live storage binding refusal', refuseStorageRoot);
} else {
  key = readFileSync(keyPath, 'utf8');
  await exercise('restart and storage diagnostics', async () => {
    const stop = JSON.parse(readFileSync(join(runtime, 'stop.json'), 'utf8'));
    const upload = JSON.parse(readFileSync(join(runtime, 'upload.json'), 'utf8'));
    const reopened = hash(subkit('files', 'download', upload.id, '--output', '-'));
    const ready = await http('/ready');
    const parsed = logs();
    const stopEvents = parsed.filter(event => ['shutdown.begin', 'shutdown.complete', 'shutdown.hard_kill'].includes(event.action))
      .map(event => ({action: event.action, at: event.ts}));
    const refused = parsed.filter(event => event.event === 'preflight.refused').map(event => ({
      code: event.code, missingParent: /parent.+(missing|exist)|create the parent/i.test(String(event.detail)),
      remediation: /create the parent|choose another folder/i.test(String(event.detail)),
    }));
    const invalidExit = Number(readFileSync(join(runtime, 'invalid-exit'), 'utf8'));
    const sameBytes = reopened === upload.saved && reopened === hash(fixture);
    goal('operator-maintenance-stop-finishes-gracefully-and-reopens-result',
      'SIGTERM gives a normal shutdown exit and the original uploaded file can be reopened after the next healthy start.',
      {stop, stopEvents, ready: ready.status, sameBytes}, stop.exit === 0 && !stop.operatorForced &&
      stopEvents.some(event => event.action === 'shutdown.complete') && ready.status === 200 && sameBytes);
    goal('operator-recover-startup-from-missing-storage-parent',
      'A missing filesystem parent prevents startup with a useful remedy. Correct configuration restores readiness and the same existing file.',
      {invalidExit, refused, ready: ready.status, sameBytes}, invalidExit !== 0 &&
      refused.some(item => item.missingParent && item.remediation) && ready.status === 200 && sameBytes);
  });
}
