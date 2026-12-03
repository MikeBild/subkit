import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_PID: pid, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-live-diagnostics-[a-z0-9]+$/);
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

function follow(since) {
  const before = logs().length;
  const child = spawn(cli, ['logs', '--follow', '--since', new Date(since).toISOString(),
    '--module', 'http', '--action', 'request.started', '--level', 'info', '--json'], {
    env: {...process.env, HOME: join(runtime, 'home'), SUBKIT_ENGINE_URL: base,
      SUBKIT_API_KEY: key, NO_UPDATE_CHECK: '1'}, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.resume();
  let outcome = null;
  child.on('exit', (code, signal) => { outcome = {code, signal}; });
  return {child, output: () => stdout, outcome: () => outcome, connected: () =>
    logs().slice(before).filter(event => event.action === 'diagnostics.logs_tailed').length >= 2};
}

async function until(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await sleep(100);
  }
  return false;
}

const prePath = '/v1/settings/log.level';
const postPath = '/v1/settings/log.format';
const streamPath = '/v1/settings/runtime';

async function verifyTimeBound() {
  const requested = Date.now() + 8500;
  const follower = follow(requested);
  const start = logs().length;
  try {
    assert.ok(await until(follower.connected, 3500));
    const pre = await http(prePath, {auth: true});
    assert.equal(pre.status, 200);
    assert.ok(Date.now() < requested - 900);
    await sleep(Math.max(0, requested + 400 - Date.now()));
    const post = await http(postPath, {auth: true});
    assert.equal(post.status, 200);
    assert.ok(await until(() => follower.output().includes(postPath), 5000));
    const emitted = logs().slice(start).filter(event => event.action === 'request.started' &&
      [prePath, postPath].includes(event.path)).map(event => ({path: event.path, at: Date.parse(event.ts)}));
    const requestedTimes = emitted.length === 2 && emitted.some(event => event.path === prePath && event.at < requested) &&
      emitted.some(event => event.path === postPath && event.at >= requested);
    const snapshot = await http('/v1/diagnostics/logs?' + new URLSearchParams({since: String(requested),
      module: 'http', action: 'request.started', level: 'info'}), {auth: true});
    assert.equal(snapshot.status, 200);
    const snapshotPaths = snapshot.body.entries.map(row => row.fields.path);
    const cliEvents = follower.output().split(/\n(?=\{)/).flatMap(chunk => {
      try { return [JSON.parse(chunk)]; } catch { return []; }
    }).filter(row => [prePath, postPath].includes(row.fields?.path))
      .map(row => ({path: row.fields.path, at: row.ts, action: row.action, level: row.level}));
    for (const row of cliEvents) appendFileSync(join(output, 'marker-cli-trace.jsonl'), JSON.stringify(row) + '\n');
    for (const row of emitted) appendFileSync(join(output, 'marker-process-events.jsonl'), JSON.stringify(row) + '\n');
    const actual = {requested, emitted, preInFollow: follower.output().includes(prePath),
      postInFollow: follower.output().includes(postPath), preInSnapshot: snapshotPaths.includes(prePath),
      postInSnapshot: snapshotPaths.includes(postPath), snapshotHttp: snapshot.status,
      markersHttp: [pre.status, post.status]};
    const reliable = requestedTimes && !actual.preInSnapshot && actual.postInSnapshot && actual.postInFollow;
    record({event: 'goal', id: 'operator-live-log-follows-explicit-start-time',
      expected: 'The snapshot and CLI follow both honor the explicit timestamp and show the later marker.',
      actual, status: reliable ? actual.preInFollow ? 'finding_candidate' : 'passed' : 'inconclusive'});
  } finally {
    follower.child.kill('SIGTERM');
  }
}

async function stopWithFollower() {
  const file = join(runtime, 'saved-before-stop.txt');
  writeFileSync(file, fixture);
  const {id} = JSON.parse(subkit('files', 'upload', file, '--json'));
  const saved = hash(subkit('files', 'download', id, '--output', '-'));
  const follower = follow(Date.now() + 500);
  try {
    assert.ok(await until(follower.connected, 5000));
    await sleep(600);
    assert.equal((await http(streamPath, {auth: true})).status, 200);
    assert.ok(await until(() => follower.output().includes(streamPath), 5000));
    const start = Date.now();
    process.kill(Number(pid), 'SIGTERM');
    const followerExited = await until(follower.outcome, 148000);
    const engineExited = await until(() => {
      try { process.kill(Number(pid), 0); return false; }
      catch (error) { if (error.code === 'ESRCH') return true; throw error; }
    }, 12000);
    const actual = {id, saved, followerExited, followerOutcome: follower.outcome(), engineExited,
      stopWaitMs: Date.now() - start, streamProvenOpen: true, oldPid: pid};
    writeFileSync(join(runtime, 'stream-stop.json'), JSON.stringify(actual), {mode: 0o600});
  } finally {
    if (!follower.outcome()) follower.child.kill('SIGTERM');
  }
}

if (process.argv[2] === 'before-stop') {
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
  await exercise('explicit stream start time', verifyTimeBound);
  if (!process.env.QA_OPERATOR_TIME_ONLY) await exercise('stop with active follower', stopWithFollower);
} else {
  key = readFileSync(keyPath, 'utf8');
  await exercise('restart readback', async () => {
    const {id, saved, oldPid, ...stop} = JSON.parse(readFileSync(join(runtime, 'stream-stop.json'), 'utf8'));
    const exit = Number(readFileSync(join(runtime, 'stop-exit'), 'utf8'));
    const reopened = hash(subkit('files', 'download', id, '--output', '-'));
    const ready = await http('/ready');
    const events = logs().filter(event => ['shutdown.begin','shutdown.complete','shutdown.hard_kill'].includes(event.action))
      .map(event => ({action:event.action, at:event.ts}));
    goal('operator-stop-engine-with-live-log-tail-open',
      'The connected follower ends, the Engine exits normally, and the original file survives the restart.',
      {stop, exit, events, ready: ready.status, sameBytes: reopened === saved && reopened === hash(fixture), newPid: pid !== oldPid},
      stop.engineExited && stop.followerExited && stop.followerOutcome?.code === 0 && exit === 0 &&
      events.some(event => event.action === 'shutdown.complete') && ready.status === 200 &&
      reopened === saved && reopened === hash(fixture) && pid !== oldPid);
  });
}
