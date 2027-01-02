// UI-29 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.file(name, text)                   writes a file into the folder the CLI runs in
//   ports.cli(args)                          the signed CLI as the operator: {exit, stdout, stderr, sha256 (of stdout)}
//   ports.request(path, {as, method, body})  HTTP as "operator", as the second operator "peer" or without a credential;
//                                            {status, body}, or {status: null, error} when nothing answers
//   ports.stop()                             SIGTERM to the Engine, then its exit: {pid, exit, forced, events}
//   ports.start(root?)                       starts the Engine with its original inputs, or with another storage root,
//                                            until it is ready or has ended: {pid, ready, exit, events}
//   ports.stored(sha256)                     paths below the configured storage root that hold these bytes
//   ports.missingRoot, ports.parentExists()  a storage root without a parent folder, and whether that parent exists
//   ports.wait(ms)                           pauses the journey
// `events` are the structured lines the Engine printed during that stop or start.
import { createHash } from 'node:crypto';

export const ids = [
  'operator-maintenance-stop-finishes-gracefully-and-reopens-result',
  'operator-persist-upload-in-configured-filesystem-root',
  'operator-recover-startup-from-missing-storage-parent',
  'operator-refuse-activation-of-superseded-runtime-candidate',
];
export const expected = [
  'SIGTERM gives a normal shutdown exit and the original uploaded file can be reopened after the next healthy start.',
  'The file identity and bytes survive the restart and its original content is under the configured root.',
  'A missing filesystem parent prevents startup with a useful remedy. Correct configuration restores readiness and the same existing file.',
  'Activating the superseded revision returns HTTP 409 with no change to the active revision. The latest revision can still be activated.',
];

export const RUNTIME = '/v1/settings/runtime';
export const FIELD = 'log.level';
// Older and newest candidate. A quieter level would hide requests from the Engine-log check.
export const CANDIDATES = ['debug', 'trace'];
// An activated setting reaches the running Engine with a short delay.
const SETTLE_TRIES = 30;
const SETTLE_MS = 500;

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const show = value => JSON.stringify(value ?? null);
const sha256 = text => createHash('sha256').update(text).digest('hex');
const brief = run => ({ exit: run.exit, stderr: String(run.stderr ?? '').slice(0, 400) });

// Every journey uploads bytes of its own, so file deduplication cannot hand it another journey's file.
async function upload(ports, name, text) {
  await ports.file(name, text);
  const run = await ports.cli(['files', 'upload', name, '--json']);
  return { ...brief(run), name, sha256: sha256(text), id: parse(run.stdout)?.id ?? null };
}
async function reopen(ports, file) {
  const run = await ports.cli(['files', 'download', file.id, '--output', '-']);
  return { ...brief(run), sha256: run.sha256 };
}
async function metadata(ports, file) {
  const { status, body } = await ports.request('/v1/files/' + file.id, { as: 'operator' });
  return { status, id: body?.id ?? null, filename: body?.filename ?? null, size_bytes: body?.size_bytes ?? null, sha256: body?.sha256 ?? null };
}

async function stopAndReopen(ports) {
  const file = await upload(ports, 'maintenance-count.txt', 'Maintenance stock count: 42 sealed cartons.\n');
  if (!file.id) return { file };
  const before = await reopen(ports, file);
  const stop = await ports.stop();
  const start = await ports.start();
  return { file, before, stop, start, after: start.ready ? await reopen(ports, file) : null };
}

async function persistUnderRoot(ports) {
  const file = await upload(ports, 'warehouse-count.txt', 'Warehouse stock count: 17 open pallets.\n');
  if (!file.id) return { file };
  const look = async () => ({ metadata: await metadata(ports, file), download: await reopen(ports, file), stored: await ports.stored(file.sha256) });
  const before = await look();
  const stop = await ports.stop();
  const start = await ports.start();
  return { file, before, stop, start, after: start.ready ? await look() : null };
}

async function recoverFromMissingParent(ports) {
  const file = await upload(ports, 'recovery-count.txt', 'Recovery stock count: 8 damaged crates.\n');
  if (!file.id) return { file };
  const before = { metadata: await metadata(ports, file), download: await reopen(ports, file) };
  await ports.stop();
  const attempt = await ports.start(ports.missingRoot);
  const refused = { ...attempt, http: (await ports.request('/ready')).status, parent_created: await ports.parentExists() };
  if (attempt.exit === null) await ports.stop();
  const start = await ports.start();
  const after = start.ready
    ? { ready: (await ports.request('/ready')).status, metadata: await metadata(ports, file), download: await reopen(ports, file) }
    : null;
  return { file, before, refused, start, after };
}

async function refuseSuperseded(ports) {
  const must = async (path, options) => {
    const { status, body, error } = await ports.request(path, options);
    if (status !== 200) throw new Error(`${options.method ?? 'GET'} ${path} answered HTTP ${status} ${body?.code ?? error ?? ''}`);
    return body;
  };
  const revisions = async () => {
    const { saved_revision, active_revision } = await must(RUNTIME, { as: 'peer' });
    return { saved: saved_revision, active: active_revision };
  };
  const save = async (from, value) => (await must('/v1/settings', { as: 'operator', method: 'PATCH',
    body: { scope: 'global', expected_revision: from, changes: { [FIELD]: value } } })).saved_revision;
  const activate = async revision => {
    const { status, body } = await ports.request('/v1/settings/revisions/' + revision + '/activate', { as: 'operator', method: 'POST' });
    return { status, code: body?.code ?? null, activation: body?.activation_status ?? null };
  };
  const effective = async () => parse((await ports.cli(['settings', 'get', FIELD, '--json'])).stdout)?.value ?? null;

  const baseline = await revisions();
  const older = await save(baseline.saved, CANDIDATES[0]);
  const newest = await save(older, CANDIDATES[1]);
  const stale = await activate(older);
  const afterStale = await revisions();
  const latest = await activate(newest);
  const afterLatest = await revisions();
  let value = await effective();
  for (let tries = 1; value !== CANDIDATES[1] && tries < SETTLE_TRIES; tries++) {
    await ports.wait(SETTLE_MS);
    value = await effective();
  }
  return { baseline, older, newest, stale, afterStale, latest, afterLatest, value };
}

const uploadProblems = file => file.exit === 0 && file.id ? [] : [`the upload exited ${file.exit} without a file id: ${file.stderr}`];
const downloadProblems = (file, run, when) => {
  if (run.exit !== 0) return [`${when} the CLI download exited ${run.exit}: ${run.stderr}`];
  return run.sha256 === file.sha256 ? [] : [`${when} the CLI downloads other bytes than the uploaded ones`];
};
const metadataProblems = (file, { status, id }, when) =>
  status === 200 && id === file.id ? [] : [`${when} the file metadata answered HTTP ${status} with id ${show(id)} instead of ${file.id}`];
const startProblems = start => start.ready ? [] : [`the Engine did not become ready again (exit ${start.exit})`];

function stopVerdict({ file, before, stop, start, after }) {
  if (!before) return uploadProblems(file);
  const logged = action => stop.events.some(event => event.action === action);
  const problems = [...uploadProblems(file), ...downloadProblems(file, before, 'before the stop')];
  if (stop.forced) problems.push('the Engine did not end after SIGTERM and had to be killed');
  else if (stop.exit !== 0) problems.push(`the Engine exited ${stop.exit} after SIGTERM instead of 0`);
  if (logged('shutdown.hard_kill')) problems.push('the Engine gave up its graceful shutdown');
  if (!logged('shutdown.complete')) problems.push('the Engine never recorded a completed shutdown');
  problems.push(...startProblems(start));
  if (after) problems.push(...downloadProblems(file, after, 'after the next start'));
  return problems;
}

function persistVerdict({ file, before, stop, start, after }) {
  if (!before) return uploadProblems(file);
  const look = (seen, when) => [
    ...metadataProblems(file, seen.metadata, when),
    ...downloadProblems(file, seen.download, when),
    ...(seen.stored.length ? [] : [`${when} the original content is not under the configured storage root`]),
  ];
  const problems = [...uploadProblems(file), ...look(before, 'before the restart'), ...startProblems(start)];
  if (start.pid === stop.pid) problems.push('the Engine still runs as the same process');
  if (after) {
    problems.push(...look(after, 'after the restart'));
    if (after.metadata.status === 200 && show(after.metadata) !== show(before.metadata))
      problems.push(`the file metadata changed in the restart: ${show(before.metadata)} became ${show(after.metadata)}`);
  }
  return problems;
}

function refusalProblems({ ready, exit, http, events, parent_created }) {
  const problems = [];
  if (ready || http !== null) problems.push('the Engine started although the parent folder of its storage root does not exist');
  else if (exit === null) problems.push('the Engine neither became ready nor ended without the parent folder of its storage root');
  else if (exit === 0) problems.push('the refused start exited 0');
  if (parent_created) problems.push('the Engine created the missing parent folder');
  const refusal = events.find(event => event.event === 'preflight.refused');
  if (!refusal) return [...problems, 'the Engine printed no startup refusal'];
  const detail = String(refusal.detail ?? '');
  if (refusal.reason !== 'root_parent_missing') problems.push(`the refusal names ${show(refusal.reason)} instead of root_parent_missing`);
  if (!detail.includes('OBJECT_STORAGE_ROOT') || !/create the parent folder|choose another folder/i.test(detail))
    problems.push(`the refusal names no remedy for OBJECT_STORAGE_ROOT: ${show(detail)}`);
  return problems;
}

function recoverVerdict({ file, before, refused, start, after }) {
  if (!before) return uploadProblems(file);
  const look = (seen, when) => [...metadataProblems(file, seen.metadata, when), ...downloadProblems(file, seen.download, when)];
  const problems = [...uploadProblems(file), ...look(before, 'before the faulty start'), ...refusalProblems(refused), ...startProblems(start)];
  if (after) {
    if (after.ready !== 200) problems.push(`after the correction /ready answered HTTP ${after.ready}`);
    problems.push(...look(after, 'after the correction'));
  }
  return problems;
}

function supersededVerdict({ baseline, older, newest, stale, afterStale, latest, afterLatest, value }) {
  const problems = [];
  if (!(baseline.saved < older && older < newest)) problems.push(`the candidates are not sequential: ${baseline.saved}, ${older}, ${newest}`);
  if (stale.status !== 409) problems.push(`activating the superseded revision ${older} answered HTTP ${stale.status} instead of 409`);
  if (afterStale.active !== baseline.active) problems.push(`the active revision changed from ${baseline.active} to ${afterStale.active} with the superseded activation`);
  if (latest.status !== 200) problems.push(`activating the newest revision ${newest} answered HTTP ${latest.status} ${show(latest.code)}`);
  if (afterLatest.active !== newest) problems.push(`the second operator reads active revision ${afterLatest.active} instead of the newest revision ${newest}`);
  if (value !== CANDIDATES[1]) problems.push(`the CLI reads ${FIELD} ${show(value)} instead of ${show(CANDIDATES[1])}`);
  return problems;
}

export const exercise = (index, ports) => [stopAndReopen, persistUnderRoot, recoverFromMissingParent, refuseSuperseded][index](ports);

export function judge(index, seen) {
  const problems = [stopVerdict, persistVerdict, recoverVerdict, supersededVerdict][index](seen);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), seen }
    : { status: 'passed', expected: expected[index], seen };
}
