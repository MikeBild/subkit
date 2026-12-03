import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-config-conflicts-[a-z0-9]+$/);
const keyPath = join(runtime, 'operator-key');
const record = data => appendFileSync(join(output, 'runtime.jsonl'),
  JSON.stringify({...data, at: new Date().toISOString()}) + '\n');
let key;
const outcomes = [];
const wire = [];

async function http(path, {auth = false, body, method, actor = key} = {}) {
  const resp = await fetch(base + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {connection: 'close', ...(auth && {authorization: 'Bearer ' + actor}), ...(body !== undefined && {'content-type': 'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(14000),
  });
  const trace = resp.headers.get('traceparent')?.split('-')[1] ?? null;
  wire.push({method: method ?? (body === undefined ? 'GET' : 'POST'), route: path, status: resp.status, trace});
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
  const verdict = passed ? 'passed' : 'failed';
  outcomes.push({id, expected, actual, status: verdict});
  record({event: 'goal', ...outcomes.at(-1)});
}

async function exercise(label, execute) {
  try {
    await execute();
  } catch (error) {
    record({event: 'interrupted', label, kind: error.name, code: error.code ?? null});
  }
}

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

const state = async (actor = key) => {
  const read = await http('/v1/settings/runtime', {auth: true, actor});
  assert.equal(read.status, 200);
  return read.body;
};
const patch = (baseline, changes, actor = key) => http('/v1/settings',
  {auth: true, actor, method: 'PATCH', body: {scope: 'global', expected_revision: baseline, changes}});
const activate = revision => http('/v1/settings/revisions/' + revision + '/activate',
  {auth: true, method: 'POST'});
const detail = async revision => {
  const read = await http('/v1/settings/revisions/' + revision, {auth: true});
  assert.equal(read.status, 200);
  return read.body;
};
const value = (document, path) => document[path] ??
  path.split('.').reduce((item, part) => item?.[part], document);
const cliValue = path => JSON.parse(subkit('settings', 'get', path, '--json')).value;
async function settle(paths) {
  let values;
  for (let count = 0; count < 30; count++) {
    values = Object.fromEntries(Object.keys(paths).map(path => [path, cliValue(path)]));
    if (Object.entries(paths).every(([path, expected]) => values[path] === expected)) break;
    await sleep(500);
  }
  return values;
}
async function screenshot(name, path, actor, verify) {
  const {chromium} = await import('playwright');
  const browser = await chromium.launch({executablePath: '/usr/bin/chromium', args: ['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 720},
      extraHTTPHeaders: {authorization: 'Bearer ' + actor}});
    const response = await page.goto(base + path);
    assert.equal(response.status(), 200);
    assert.ok(verify(await response.json()), 'Screenshot must show the asserted HTTP readback');
    await page.screenshot({path: join(output, name + '.png')});
  } finally {
    await browser.close();
  }
}
const clip = r => ({status: r.status, code: r.body.code, saved: r.body.saved_revision,
  active: r.body.active_revision, activation: r.body.activation_status});


let peer;
await exercise('two independent operator identities', async () => {
  const member = await http('/v1/identity/users', {auth: true, body: {
    email: 'second-operator@example.test', display_name: 'Second operator', role: 'admin'}});
  assert.equal(member.status, 201);
  const issued = await http('/v1/identity/api-keys', {auth: true, body: {owner_kind: 'user',
    owner_id: member.body.id, name: 'Second operator conflict fixture'}});
  assert.equal(issued.status, 201);
  peer = issued.body.plaintext_key;
  assert.ok(peer);
  const identities = await Promise.all([key, peer].map(actor => http('/v1/identity/whoami', {auth: true, actor})));
  const actual = {http: identities.map(receipt => receipt.status),
    distinct: identities[0].body.id !== identities[1].body.id,
    sameTenant: identities[0].body.tenant_id === identities[1].body.tenant_id,
    operator: identities.map(receipt => receipt.body.engine_operator)};
  record({event: 'fixture', actual});
  assert.ok(actual.http.every(status => status === 200) && actual.distinct && actual.sameTenant);
});

await exercise('invalid batch is atomic', async () => {
  assert.ok(peer);
  const baseline = await state();
  const baselineDetail = await detail(baseline.saved_revision);
  const before = cliValue('log.level');
  const refused = await patch(baseline.saved_revision, {'log.level': 'warn', 'errors.ring_size': 0});
  const after = await state(peer);
  const afterDetail = await detail(after.saved_revision);
  const safe = {refused: clip(refused), savedBefore: baseline.saved_revision, savedAfter: after.saved_revision,
    activeBefore: baseline.active_revision, activeAfter: after.active_revision,
    digestUnchanged: baselineDetail.digest === afterDetail.digest, effectiveBefore: before,
    effectiveAfter: cliValue('log.level')};
  await screenshot('invalid-batch-active-value', '/v1/settings/log.level', peer,
    body => body.value === safe.effectiveAfter);
  goal('operator-reject-invalid-runtime-batch-without-partial-write',
    'The mixed batch returns HTTP 422, creates no revision and leaves the effective setting unchanged.',
    safe, refused.status === 422 && refused.body.code === "validation_failed" && safe.savedBefore === safe.savedAfter &&
      safe.activeBefore === safe.activeAfter && safe.digestUnchanged && safe.effectiveBefore === safe.effectiveAfter);
});

await exercise('simultaneous revision edits', async () => {
  assert.ok(peer);
  const baselines = await Promise.all([state(), state(peer)]);
  const shared = baselines[0].saved_revision;
  assert.equal(baselines[1].saved_revision, shared);
  const edits = [
    {actor: key, changes: {'log.level': 'debug'}},
    {actor: peer, changes: {'log.format': 'json'}},
  ];
  const writes = await Promise.all(edits.map(({actor, changes}) => patch(shared, changes, actor)));
  const afterRace = await state(peer);
  const winner = writes.findIndex(result => result.status === 200);
  const loser = writes.findIndex(result => result.status === 409 && result.body.code === 'revision_conflict');
  if (winner < 0 || loser < 0) {
    goal('operator-retry-concurrent-runtime-revision-without-lost-changes',
      'Exactly one writer saves the revision. The other receives a revision conflict.',
      {shared, writes: writes.map(clip), latest: afterRace.saved_revision}, false);
    return;
  }
  const winningRevision = await detail(writes[winner].body.saved_revision);
  const {actor, changes} = edits[loser];
  const rebased = await patch(afterRace.saved_revision, changes, actor);
  const merged = await detail(rebased.body.saved_revision);
  const activation = await activate(rebased.body.saved_revision);
  const freshState = await state(peer);
  const values = await settle({'log.level': 'debug', 'log.format': 'json'});
  const effective = {level: values['log.level'], format: values['log.format']};
  const original = await detail(writes[winner].body.saved_revision);
  const actual = {originalRevision: shared, writes: writes.map(clip), retried: clip(rebased),
    activation: clip(activation), revisionImmutable: original.digest === winningRevision.digest,
    merged: {level: value(merged.document, 'log.level'), format: value(merged.document, 'log.format')},
    effective, newestActive: freshState.active_revision === rebased.body.saved_revision};
  await screenshot('merged-effective-level', '/v1/settings/log.level', peer,
    body => body.value === effective.level);
  await screenshot('merged-effective-format', '/v1/settings/log.format', peer,
    body => body.value === effective.format);
  goal('operator-retry-concurrent-runtime-revision-without-lost-changes',
    'A stale writer gets 409, can save from the new baseline and both changes become effective without mutating the first revision.',
    actual, rebased.status === 200 && activation.status === 200 && actual.revisionImmutable &&
      actual.merged.level === 'debug' && actual.merged.format === 'json' &&
      effective.level === 'debug' && effective.format === 'json' && actual.newestActive);
});

await exercise('superseded candidate activation', async () => {
  const baseline = await state();
  const older = await patch(baseline.saved_revision, {'log.level': 'warn'});
  assert.equal(older.status, 200);
  const newer = await patch(older.body.saved_revision, {'log.level': 'trace'});
  assert.equal(newer.status, 200);
  const stale = await activate(older.body.saved_revision);
  const afterStale = await state(peer);
  const newerActivation = await activate(newer.body.saved_revision);
  const active = await state();
  const actual = {old: older.body.saved_revision, newest: newer.body.saved_revision,
    staleActivation: clip(stale), afterStale: afterStale.active_revision, baseline: baseline.active_revision,
    newestActivation: clip(newerActivation), active: active.active_revision, effective: (await settle({'log.level': 'trace'}))['log.level']};
  await screenshot('newest-active-value', '/v1/settings/log.level', peer,
    body => body.value === actual.effective);
  goal('operator-refuse-activation-of-superseded-runtime-candidate',
    'Activating the superseded revision returns HTTP 409 with no change to the active revision. The latest revision can still be activated.',
    actual, stale.status === 409 && stale.body.code === 'revision_conflict' && afterStale.active_revision === baseline.active_revision &&
      newerActivation.status === 200 && active.active_revision === newer.body.saved_revision &&
      actual.effective === 'trace');
});

await sleep(250);
const events = readFileSync(join(runtime, 'engine.private.log'), 'utf8').split('\n').flatMap(line => {
  try { return [JSON.parse(line)]; } catch { return []; }
}).filter(line => line.module === 'http' && line.action === 'request.completed' && line.path?.startsWith('/v1/settings'))
  .map(line => ({at: line.ts, route: line.path, method: line.method, status: line.status,
    trace: line.trace_id ?? null, executionId: line.execution_id ?? null}));
writeFileSync(join(output, 'settings-engine-http.jsonl'), events.map(row => JSON.stringify(row)).join('\n') + '\n');
const settings = wire.filter(row => row.route.startsWith('/v1/settings'));
const missing = settings.filter(row => !row.trace || !events.some(event => event.trace === row.trace &&
  event.route === row.route && event.method === row.method && event.status === row.status));
writeFileSync(join(output, 'result.json'), JSON.stringify({journeys: outcomes, wire: settings,
  engineMatched: settings.length - missing.length, missing}, null, 2) + '\n');
assert.equal(missing.length, 0, 'Every settings request must match a timestamped Engine event');
assert.equal(outcomes.length, 3, 'Every requested journey must emit a verdict');
