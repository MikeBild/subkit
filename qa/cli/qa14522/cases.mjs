// QA-14522 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.request(path, {as, method, body})  HTTP as "operator" or as the second operator "peer": {status, body}
//   ports.cli(args, {as})                    the signed CLI: {exit, stdout, stderr}
//   ports.write(name, text)                  a local file for the CLI; answers its path
//   ports.disk(root)                         every stored file below a folder, read from disk: [{path, sha256}]
//   ports.roots                              {live, other}: the folder the Engine started with, and another usable one
//   ports.wait(ms)                           pauses the journey
import { createHash, randomUUID } from 'node:crypto';

const BATCH = 'operator-reject-invalid-runtime-batch-without-partial-write';
const STORAGE = 'operator-reject-live-storage-root-change-without-moving-objects';
export const ids = [BATCH, STORAGE];
export const expected = {
  [BATCH]: 'The mixed batch returns HTTP 422, creates no revision and leaves the effective setting unchanged.',
  [STORAGE]: 'The normal Settings API refuses edits to the bootstrap storage binding, and a later upload still lands in the original root.',
};

const LEVEL = 'log.level';
const RING = 'errors.ring_size';
const BACKEND = 'storage.backend';
const ROOT = 'storage.filesystem.root';
// A write that leaked would reach the running configuration a moment later, so everything is read again after this pause.
export const SETTLE_MS = 5000;

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const sha256 = text => createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const answer = ({ status, body }) => ({ status, code: body?.code ?? null });

async function read(ports, path) {
  const { status, body } = await ports.request(path, { as: 'peer' });
  if (status !== 200) throw new Error(`GET ${path} answered HTTP ${status} ${body?.code ?? ''}`);
  return body;
}
const httpValue = async (ports, path) => (await read(ports, '/v1/settings/' + path)).value;
async function cliValue(ports, path) {
  const run = await ports.cli(['settings', 'get', path, '--json'], { as: 'peer' });
  const printed = parse(run.stdout);
  if (run.exit !== 0 || !printed || !('value' in printed)) throw new Error(`subkit settings get ${path} exited ${run.exit}: ${String(run.stderr).slice(0, 200)}`);
  return printed.value;
}

// What the second operator sees of the configuration: its state, the whole revision history and the named settings.
async function look(ports, paths) {
  const { saved_revision, active_revision, activation_status, pending_restart_fields } = await read(ports, '/v1/settings/runtime');
  const revisions = (await read(ports, '/v1/settings/revisions')).items.map(({ revision, digest }) => ({ revision, digest }));
  const values = {};
  for (const path of paths) values[path] = { http: await httpValue(ports, path), cli: await cliValue(ports, path) };
  return { saved_revision, active_revision, activation_status, pending_restart_fields, revisions, values };
}

function changeProblems(before, after, when) {
  const problems = [];
  const compare = (name, a, b) => { if (!same(a, b)) problems.push(`${name} changed ${when} the refused request: ${JSON.stringify(a)} became ${JSON.stringify(b)}`); };
  for (const field of ['saved_revision', 'active_revision', 'activation_status', 'pending_restart_fields', 'revisions']) compare(field, before[field], after[field]);
  for (const [path, value] of Object.entries(before.values)) {
    compare(path + ' over HTTP', value.http, after.values[path].http);
    compare(path + ' in the CLI', value.cli, after.values[path].cli);
  }
  return problems;
}

// ---- A batch with a valid log level and an invalid ring size ----

async function exerciseBatch(ports) {
  const paths = [LEVEL, RING];
  const baseline = await look(ports, paths);
  // Never above "info": the Engine-log check needs the request entries.
  const level = baseline.values[LEVEL].http === 'debug' ? 'trace' : 'debug';
  const patch = changes => ports.request('/v1/settings', { as: 'operator', method: 'PATCH',
    body: { scope: 'global', expected_revision: baseline.saved_revision, changes } });
  const refused = answer(await patch({ [LEVEL]: level, [RING]: 0 }));
  const reopened = await look(ports, paths);
  await ports.wait(SETTLE_MS);
  const settled = await look(ports, paths);
  // Control: the valid half alone is accepted on the same revision, and the same readback shows it once it is active.
  const saved = await patch({ [LEVEL]: level });
  const control = { level, saved: answer(saved), activated: null, effective: null };
  if (saved.status === 200) {
    control.activated = answer(await ports.request(`/v1/settings/revisions/${saved.body.saved_revision}/activate`, { as: 'operator', method: 'POST' }));
    for (let count = 0; count < 30; count++) {
      control.effective = { http: await httpValue(ports, LEVEL), cli: await cliValue(ports, LEVEL) };
      if (control.effective.http === level && control.effective.cli === level) break;
      await ports.wait(500);
    }
  }
  return { baseline, refused, reopened, settled, control };
}

function batchProblems({ baseline, refused, reopened, settled, control }) {
  const problems = [];
  if (refused.status !== 422) problems.push(`the mixed batch answered HTTP ${refused.status} ${JSON.stringify(refused.code)} instead of 422`);
  problems.push(...changeProblems(baseline, reopened, 'right after'), ...changeProblems(baseline, settled, SETTLE_MS + ' ms after'));
  if (control.saved.status !== 200) problems.push(`the valid log level alone answered HTTP ${control.saved.status} ${JSON.stringify(control.saved.code)}`);
  else if (control.activated.status !== 200 || control.effective.http !== control.level || control.effective.cli !== control.level)
    problems.push(`the readback cannot show a change: after activating log level ${control.level} (HTTP ${control.activated.status}) it reads ${JSON.stringify(control.effective)}`);
  return problems;
}

// ---- An edit of the folder the running Engine stores files in ----

async function upload(ports, name) {
  const text = `Operating stock summary ${name} ${randomUUID()}: 42 sealed cartons.\n`;
  const run = await ports.cli(['files', 'upload', await ports.write(name + '.txt', text), '--json'], { as: 'operator' });
  return { exit: run.exit, stderr: String(run.stderr).slice(0, 300), id: parse(run.stdout)?.id ?? null, sha256: sha256(text) };
}
async function download(ports, file) {
  if (!file.id) return { exit: null, sha256: null };
  const run = await ports.cli(['files', 'download', file.id, '--output', '-'], { as: 'peer' });
  return { exit: run.exit, stderr: String(run.stderr).slice(0, 300), sha256: sha256(run.stdout) };
}

async function exerciseStorage(ports) {
  const { live, other } = ports.roots;
  const disk = async () => ({ live: await ports.disk(live), other: await ports.disk(other) });
  const paths = [BACKEND, ROOT];
  const earlier = await upload(ports, 'before-refusal');
  const before = { ...await look(ports, paths), disk: await disk() };
  const attempts = [];
  const attempt = async (name, path, method, body) =>
    attempts.push({ name, ...answer(await ports.request(path, { as: 'operator', method, body })) });
  await attempt('PUT', '/v1/settings/' + ROOT, 'PUT', { value: other });
  // `force` skips the restart guard, so this refusal is about the binding itself.
  await attempt('PUT with force', '/v1/settings/' + ROOT, 'PUT', { value: other, force: true });
  await attempt('PATCH', '/v1/settings', 'PATCH', { scope: 'global', expected_revision: before.saved_revision, changes: { [ROOT]: other } });
  const reopened = await look(ports, paths);
  const later = await upload(ports, 'after-refusal');
  const after = { disk: await disk() };
  return { roots: ports.roots, before, attempts, reopened, after,
    earlier: { ...earlier, download: await download(ports, earlier) }, later: { ...later, download: await download(ports, later) } };
}

function storageProblems({ roots, before, attempts, reopened, after, earlier, later }) {
  const problems = [];
  const stored = (rows, file) => rows.filter(row => row.sha256 === file.sha256).map(row => row.path);
  for (const { name, status, code } of attempts)
    if (status !== 422) problems.push(`${name} answered HTTP ${status} ${JSON.stringify(code)} instead of refusing the storage binding with 422`);
  for (const [when, view] of [['before', before], ['after', reopened]])
    for (const [path, value] of [[BACKEND, 'filesystem'], [ROOT, roots.live]])
      for (const [channel, seen] of [['over HTTP', view.values[path].http], ['in the CLI', view.values[path].cli]])
        if (seen !== value) problems.push(`${path} ${channel} is ${JSON.stringify(seen)} instead of ${JSON.stringify(value)} ${when} the edits`);
  problems.push(...changeProblems(before, reopened, 'right after'));
  for (const [name, file] of [['earlier file', earlier], ['later upload', later]]) {
    if (file.exit !== 0 || !file.id) problems.push(`the ${name} exited ${file.exit} without a stored file: ${file.stderr}`);
    else if (file.download.exit !== 0 || file.download.sha256 !== file.sha256) problems.push(`the ${name} does not read back with the same bytes (exit ${file.download.exit}): ${file.download.stderr}`);
  }
  const copies = stored(after.disk.live, later).length;
  if (copies !== 1) problems.push(`the later upload is stored ${copies} times in the original folder instead of once`);
  const places = [stored(before.disk.live, earlier), stored(after.disk.live, earlier)];
  if (places[0].length !== 1 || !same(...places)) problems.push(`the earlier file moved: ${JSON.stringify(places[0])} became ${JSON.stringify(places[1])}`);
  if (after.disk.other.length) problems.push(`the other folder holds ${after.disk.other.length} files`);
  return problems;
}

const cases = {
  [BATCH]: { exercise: exerciseBatch, problems: batchProblems },
  [STORAGE]: { exercise: exerciseStorage, problems: storageProblems },
};
export const exercise = (id, ports) => cases[id].exercise(ports);
export function judge(id, observation) {
  const problems = cases[id].problems(observation);
  return problems.length
    ? { status: 'failed', expected: expected[id], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[id], observation };
}
