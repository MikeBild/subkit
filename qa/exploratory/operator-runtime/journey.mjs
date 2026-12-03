import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_PID: pid, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-runtime-[a-z0-9]+$/);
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

function compose(...args) {
  execFileSync('docker', ['compose', '-p', project, '-f', join(runtime, 'evidence/docker-compose.yml'), ...args],
    {stdio: 'ignore', timeout: 90000});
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

async function setting(value) {
  assert.equal((await http('/v1/settings/log.level', {auth: true, method: 'PUT', body: {value}})).status, 200);
  for (let attempt = 0; attempt < 24; attempt++) {
    const sample = await http('/v1/settings/log.level', {auth: true});
    if (sample.body.value === value) return;
    await sleep(500);
  }
  throw new Error('Setting was not effective by the fixture deadline');
}

async function loggingAndThrottling() {
  async function marker(label) {
    const start = logs().length;
    assert.equal((await http('/openapi.json')).status, 200);
    await sleep(100);
    const emitted = logs().slice(start);
    return {label, routine: emitted.filter(e => e.level === 'info' && e.path === '/openapi.json').length};
  }
  const before = await marker('info');
  await setting('warn');
  const warn = await marker('warn');
  const start = logs().length;
  let count = 0;
  let limited;
  while (count < 115) {
    count++;
    const probe = await http('/openapi.json');
    if (probe.status === 429) {
      limited = probe;
      break;
    }
    assert.equal(probe.status, 200);
  }
  if (limited) {
    const seconds = Number(limited.retry);
    assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 120);
    const delayStart = Date.now();
    await sleep(seconds * 1000 + 200);
    const reopened = await http('/openapi.json');
    goal('api-anonymous-client-honors-retry-after-and-recovers',
      'The bounded anonymous client receives 429 and Retry-After; the same API opens after the advertised wait.',
      {requests: count, http: limited.status, code: limited.body.code, retryAfterSeconds: seconds,
        actualWaitMs: Date.now() - delayStart, reopened: reopened.status, publicSpec: Boolean(reopened.body.openapi)},
      limited.body.code === 'rate_limit_exceeded' && reopened.status === 200 && Boolean(reopened.body.openapi));
  } else {
    goal('api-anonymous-client-honors-retry-after-and-recovers',
      'The bounded anonymous client receives 429 and Retry-After; the same API opens after the advertised wait.',
      {requests: count, lastStatus: 200}, false);
  }
  const warnings = logs().slice(start).filter(e => e.level === 'warn' && e.action === 'rate_limit_exceeded').length;
  await setting('info');
  const restored = await marker('restored-info');
  goal('operator-log-level-filters-emitted-runtime-events',
    'At warn the engine suppresses routine request records and retains warnings. At restored info routine records return.',
    {before, warn, restored, warnings}, before.routine > 0 && warn.routine === 0 && restored.routine > 0 && warnings > 0);
}

async function databaseRouting() {
  async function probe() {
    const [live, ready] = await Promise.all([http('/health'), http('/ready')]);
    process.kill(Number(pid), 0);
    return {live: live.status, liveStatus: live.body.status, ready: ready.status,
      failing: ready.body.failing, checks: ready.body.checks, liveCache: live.cache, readyCache: ready.cache};
  }
  const baseline = await probe();
  assert.equal(baseline.ready, 200);
  let outage;
  try {
    compose('stop', 'postgres');
    outage = await probe();
  } finally {
    compose('up', '-d', '--wait', '--wait-timeout', '60', 'postgres');
  }
  let recovered = await probe();
  for (let attempt = 0; recovered.ready !== 200 && attempt < 8; attempt++) {
    await sleep(1000);
    recovered = await probe();
  }
  goal('operator-route-away-from-live-engine-with-unavailable-database',
    'The same engine remains live during dependency loss, reports database as the only readiness failure and rejoins once the database returns. Probes forbid caching.',
    {baseline, outage, recovered, sameEngineProcess: true},
    [baseline, outage, recovered].every(p => p.live === 200 && p.liveStatus === 'ok' &&
      p.liveCache === 'no-store' && p.readyCache === 'no-store') &&
    outage.ready === 503 && outage.checks?.database === 'fail' && outage.checks?.lifecycle === 'pass' &&
    JSON.stringify(outage.failing) === '["database"]' && recovered.ready === 200 && recovered.failing?.length === 0);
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
  await exercise('filesystem upload', async () => {
    const filename = join(runtime, 'stock.txt');
    writeFileSync(filename, fixture);
    const {id} = JSON.parse(subkit('files', 'upload', filename, '--json'));
    assert.match(id, /^fid_[a-f0-9-]{36}$/);
    const saved = hash(subkit('files', 'download', id, '--output', '-'));
    writeFileSync(join(runtime, 'upload.json'), JSON.stringify({id, saved, pid}), {mode: 0o600});
  });
  if (!process.env.QA_OPERATOR_DATABASE_ONLY) await exercise('logging and throttling', loggingAndThrottling);
  await exercise('database routing', databaseRouting);
} else {
  key = readFileSync(keyPath, 'utf8');
  await exercise('filesystem persistence', async () => {
    const upload = JSON.parse(readFileSync(join(runtime, 'upload.json'), 'utf8'));
    const file = await http('/v1/files/' + upload.id, {auth: true});
    const reopened = hash(subkit('files', 'download', upload.id, '--output', '-'));
    const root = join(runtime, 'objects');
    const objects = readdirSync(root, {recursive: true, withFileTypes: true}).filter(entry => entry.isFile());
    const diskMatches = objects.filter(entry =>
      hash(readFileSync(join(entry.parentPath, entry.name))) === hash(fixture)).length;
    goal('operator-persist-upload-in-configured-filesystem-root',
      'The original file ID reopens after engine restart and its exact bytes exist in the configured filesystem root.',
      {metadataStatus: file.status, sameId: file.body.id === upload.id,
        baselineHash: upload.saved, reopenedHash: reopened, diskMatches, newEngineProcess: pid !== upload.pid},
      file.status === 200 && file.body.id === upload.id && upload.saved === hash(fixture) &&
      reopened === upload.saved && diskMatches === 1 && pid !== upload.pid);
  });
}
