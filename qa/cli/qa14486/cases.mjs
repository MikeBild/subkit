// QA-14486 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args)                                the signed CLI as the workspace owner, through the recording
//                                                  proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.spawnCli(args)                           the same CLI as a long-running process: {done: Promise<run>}
//   ports.cutStreams()                             drops only the CLI's open execution streams in the proxy;
//                                                  answers how many it cut
//   ports.request(path, {as | key, method, body})   HTTP as "owner" or as the separately invited "reader";
//                                                  throws on a non-2xx answer
//   ports.bytes(path, {as})                        raw HTTP body as {status, size, sha256}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.receiver                                 the loopback connector target: {url, received, holding(),
//                                                  release()}; a GET /hold stays open until release()
//   ports.until(read, accept)                      polls read() until accept(value); answers the last value
//   ports.file(name, content)                      writes a fixture file into the case folder, answers its path
//   ports.digest(content)                          SHA-256 hex of a string or buffer
//   ports.execution(id)                            claims an execution started inside the case
import { setTimeout as delay } from 'node:timers/promises';

export const ids = [
  'cli-reopen-observation-after-disconnected-workflow-follow',
  'cli-replace-file-at-inline-byte-cap-preserving-history',
  'cli-resave-identical-workflow-definition-without-version-rotation',
];
export const expected = [
  'Losing the original CLI stream cannot cancel the execution. A new tail process can read its terminal event.',
  'Replacing a file with exactly 5 MiB succeeds on its original ID. The current bytes match the replacement and the earlier version still returns the original bytes.',
  'Reapplying the exact same definition retains its workflow ID and ordered history. Editing a transform creates exactly one new version on that same workflow.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr, calls }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400), ...(calls ? { calls } : {}) });
const transform = (id, marker) => ({ id, kind: 'transform', language: 'javascript',
  expression: 'return { checkpoint: ' + JSON.stringify(marker) + ' };' });
const TERMINAL = new Set(['succeeded', 'failed', 'refused', 'aborted', 'cancelled', 'canceled', 'timed_out']);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

// ---- 1. Reopen the observation of a saved workflow after its CLI stream was cut ----

export const HOLD = '/hold';
export const FOLLOWER_GRACE_MS = 20000;

async function reopenAfterCut(ports) {
  const connector = await ports.request('/v1/connectors', { as: 'owner', method: 'POST', body: {
    name: 'QA14486 dispatch transport', slug: 'qa14486-dispatch-transport', driver: 'http', environment: 'dev',
    base_url: ports.receiver.url, auth_type: 'none',
  } });
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: {
    name: 'QA14486 dispatch follow reconnect', slug: 'qa14486-dispatch-follow-reconnect',
    steps: [transform('first', 'started'),
      { id: 'wait-for-transport-drop', kind: 'request', connector_id: connector.id, method: 'GET', path: HOLD,
        boundary: { variables: {}, max_body_bytes: 0, max_calls: 1 } },
      transform('finish', 'completed-once')],
  } });
  const workflowPath = '/v1/workflows/' + created.id;
  // An approval is a human act: it goes through the owner's Cockpit session.
  const preview = await ports.request(workflowPath + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
  await ports.session(workflowPath + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs: 4,
  } });
  // Independent channel: the separately invited administrator lists the workflow's executions.
  const executions = async () => ((await ports.request('/v1/executions?limit=50', { as: 'reader' })).items ?? [])
    .filter(item => item.workflow_id === created.id).map(item => ({ id: item.id, status: item.status }));
  const original = ports.spawnCli(['workflows', 'run', created.id, '--follow']);
  let follower, cut = 0, running = [], afterCut = [];
  try {
    const held = await ports.until(() => ports.receiver.holding(), Boolean);
    running = await ports.until(executions, rows => rows.some(row => row.status === 'running'));
    if (held && running.some(row => row.status === 'running')) cut = ports.cutStreams();
    if (cut) {
      // A follower that reconnects on its own keeps waiting for the held workflow; it is not awaited here.
      follower = await Promise.race([original.done, delay(FOLLOWER_GRACE_MS).then(() => undefined)]);
      // The workflow is still held: nothing may have ended it while its observer was lost.
      afterCut = await executions();
    }
  } finally {
    ports.receiver.release();
    follower ??= await original.done;
  }
  const printed = follower.stderr.match(new RegExp('execution (' + UUID.source + ') queued'))?.[1] ?? null;
  const executionId = printed ?? running[0]?.id ?? null;
  if (executionId) ports.execution(executionId);
  const final = executionId
    ? await ports.until(() => ports.request('/v1/executions/' + executionId, { as: 'reader' }), row => TERMINAL.has(row?.status))
    : null;
  const tail = executionId ? await ports.cli(['executions', 'tail', executionId]) : null;
  const events = tail ? tail.stdout.split('\n').map(parse).filter(Boolean) : [];
  return {
    workflow: created.id,
    executionId, printed,
    running, cut, afterCut,
    follower: { ...cliRow(follower), terminalEvents: follower.stdout.split('\n').map(parse).filter(row => /^execution\.(succeeded|failed|refused|aborted|timed_out)$/.test(row?.type ?? '')).map(row => row.type) },
    final: final && { id: final.id ?? null, status: final.status ?? null },
    tail: tail && { ...cliRow(tail), events: events.map(row => ({ type: row.type ?? null, execution_id: row.execution_id ?? null })) },
    saved: await executions(),
  };
}

function verdictOfReopen(seen) {
  if (!seen.executionId) return [`workflows run --follow started no execution the CLI or the reader could name (exit ${seen.follower.exit}: ${seen.follower.stderr})`];
  if (!seen.running.some(row => row.id === seen.executionId && row.status === 'running'))
    return [`the reader never saw execution ${seen.executionId} running while the workflow was held (saw ${JSON.stringify(seen.running)})`];
  if (seen.cut < 1) return ['the CLI held no open execution stream that could be cut while the workflow was running'];
  const problems = [];
  if (seen.printed && seen.printed !== seen.running.find(row => row.status === 'running').id)
    problems.push(`the CLI followed execution ${seen.printed}, but the reader saw ${seen.running.find(row => row.status === 'running').id} running`);
  const lost = seen.afterCut.find(row => row.id === seen.executionId);
  if (lost && TERMINAL.has(lost.status)) problems.push(`losing the CLI stream ended the held execution as ${lost.status}`);
  if (seen.final?.status !== 'succeeded') problems.push(`the original execution finished as ${seen.final?.status ?? 'nothing'} instead of succeeded`);
  if (!seen.tail || seen.tail.exit !== 0) problems.push(`a fresh executions tail for ${seen.executionId} exited ${seen.tail?.exit} (${seen.tail?.stderr ?? ''})`);
  const terminal = (seen.tail?.events ?? []).filter(row => /^execution\.(succeeded|failed|refused|aborted|timed_out)$/.test(row.type ?? ''));
  if (terminal.length !== 1 || terminal[0].type !== 'execution.succeeded')
    problems.push(`the fresh tail read terminal events [${terminal.map(row => row.type)}] instead of one execution.succeeded`);
  if (seen.saved.length !== 1) problems.push(`the reader lists ${seen.saved.length} executions of the workflow instead of one`);
  return problems;
}

// ---- 2. Replace a file at the exact inline byte cap and keep its history ----

export const CAP = 5 * 1024 * 1024;
export const ORIGINAL = Buffer.from('Inbound stock statement before replacement\n');
// A position-dependent pattern: a truncated, shifted or padded replacement changes the digest.
export const REPLACEMENT = Buffer.from(Uint8Array.from({ length: CAP }, (_, at) => (at * 7 + (at >> 12)) % 251));

async function replaceAtCap(ports) {
  const local = { original: { size: ORIGINAL.length, sha256: ports.digest(ORIGINAL) },
    replacement: { size: REPLACEMENT.length, sha256: ports.digest(REPLACEMENT) } };
  const uploaded = await ports.cli(['files', 'upload', ports.file('stock-statement.txt', ORIGINAL), '--json']);
  const id = parse(uploaded.stdout)?.id ?? null;
  const upload = { ...cliRow(uploaded), id };
  if (uploaded.exit !== 0 || !id) return { local, upload };
  const path = '/v1/files/' + encodeURIComponent(id);
  // Independent channel: the separately invited administrator reads versions and bytes.
  const versions = async () => ((await ports.request(path + '/versions', { as: 'reader' })).items ?? [])
    .map(({ version, current }) => ({ version, current }));
  const before = await versions();
  const replaced = await ports.cli(['files', 'replace', id, ports.file('stock-replacement.bin', REPLACEMENT), '--json']);
  const body = parse(replaced.stdout);
  const replace = { ...cliRow(replaced), id: body?.id ?? null, size_bytes: body?.size_bytes ?? null,
    statuses: replaced.calls.filter(call => call.path === path + '/replace').map(call => call.status) };
  return { local, upload, before, replace, after: await versions(),
    current: await ports.bytes(path + '/content', { as: 'reader' }),
    earlier: await ports.bytes(path + '/versions/1/content', { as: 'reader' }) };
}

function verdictOfReplace(seen) {
  const { upload, local } = seen;
  if (upload.exit !== 0 || !upload.id) return [`files upload of the original failed (exit ${upload.exit}: ${upload.stderr})`];
  if (JSON.stringify(seen.before) !== JSON.stringify([{ version: 1, current: true }]))
    return [`the uploaded file starts with versions ${JSON.stringify(seen.before)} instead of one current version 1`];
  const problems = [];
  const { replace } = seen;
  if (replace.exit !== 0) problems.push(`files replace with exactly ${CAP} bytes exited ${replace.exit} (HTTP ${replace.statuses.join(',') || 'none'}: ${replace.stderr})`);
  else if (replace.id !== upload.id) problems.push(`files replace answered file ${replace.id} instead of the original ${upload.id}`);
  const after = [...seen.after].sort((a, b) => b.version - a.version);
  if (JSON.stringify(after) !== JSON.stringify([{ version: 2, current: true }, { version: 1, current: false }]))
    problems.push(`the reader sees versions ${JSON.stringify(seen.after)} instead of current version 2 above version 1`);
  const same = (read, want) => read.status === 200 && read.size === want.size && read.sha256 === want.sha256;
  if (!same(seen.current, local.replacement))
    problems.push(`the current content reads HTTP ${seen.current.status} with ${seen.current.size} bytes (SHA-256 ${seen.current.sha256}) instead of the ${local.replacement.size}-byte replacement (SHA-256 ${local.replacement.sha256})`);
  if (!same(seen.earlier, local.original))
    problems.push(`version 1 reads HTTP ${seen.earlier.status} with ${seen.earlier.size} bytes (SHA-256 ${seen.earlier.sha256}) instead of the ${local.original.size}-byte original (SHA-256 ${local.original.sha256})`);
  return problems;
}

// ---- 3. Reapply a definition without rotating the workflow version ----

export const definition = (marker = 'initial') => ({ name: 'QA14486 resave definition', slug: 'qa14486-resave-definition',
  steps: [{ id: 'marker', kind: 'transform', language: 'javascript', expression: 'return { marker: ' + JSON.stringify(marker) + ' };' }] });

async function resaveIdentical(ports) {
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition() });
  const path = '/v1/workflows/' + created.id;
  // Independent channel: the separately invited administrator reads the ordered revision history.
  const history = async () => ((await ports.request(path + '/history', { as: 'reader' })).items ?? [])
    .map(({ id, version, checksum }) => ({ id, version, checksum }));
  const update = async file => {
    const run = await ports.cli(['workflows', 'update', created.id, '--skip-checks', '--json', '--file', file]);
    return { ...cliRow(run), id: parse(run.stdout)?.id ?? null };
  };
  const before = await history();
  const same = await update(ports.file('unchanged.json', JSON.stringify(definition())));
  const afterSame = await history();
  const changed = await update(ports.file('changed.json', JSON.stringify(definition('revised'))));
  const afterChange = await history();
  return { workflow: created.id, before, same, afterSame, changed, afterChange };
}

function verdictOfResave(seen) {
  const { before } = seen;
  if (before.length !== 1) return [`the new workflow starts with ${before.length} revisions instead of one`];
  const problems = [];
  for (const [label, run] of [['identical', seen.same], ['changed', seen.changed]]) {
    if (run.exit !== 0) problems.push(`workflows update with the ${label} definition exited ${run.exit} (${run.stderr})`);
    else if (run.id !== seen.workflow) problems.push(`workflows update with the ${label} definition answered workflow ${run.id} instead of ${seen.workflow}`);
  }
  const text = JSON.stringify;
  if (text(seen.afterSame) !== text(before))
    problems.push(`reapplying the identical definition changed the history from ${text(before)} to ${text(seen.afterSame)}`);
  const { afterChange } = seen;
  if (afterChange.length !== before.length + 1)
    problems.push(`editing the transform left ${afterChange.length} revisions instead of exactly ${before.length + 1}`);
  else {
    if (text(afterChange.slice(1)) !== text(before)) problems.push(`editing the transform rewrote the earlier history to ${text(afterChange.slice(1))}`);
    if (afterChange[0].version !== before[0].version + 1) problems.push(`the new revision is version ${afterChange[0].version} instead of ${before[0].version + 1}`);
    if (afterChange[0].checksum === before[0].checksum) problems.push('the new revision keeps the checksum of the unchanged definition');
  }
  return problems;
}

export async function exercise(index, ports) {
  return [reopenAfterCut, replaceAtCap, resaveIdentical][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfReopen, verdictOfReplace, verdictOfResave][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
