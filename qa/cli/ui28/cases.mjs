// UI-28 cli journey. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args)                              the signed CLI as the operator, through the recording proxy:
//                                                {exit, stdout, stderr, calls: [{method, path, status, code?}]}
//   ports.request(path, {as, method, body})      HTTP as "operator" or as the second operator "peer"; throws on non-2xx
//   ports.wait(ms)                               pauses the journey
export const id = 'operator-keeps-pending-settings-when-unsupervised-restart-is-refused';
export const expected = 'The unsupervised CLI restart is refused with not_supervised. The pending revision and boot identity remain unchanged.';

export const STATUS = '/v1/system/restart-status';
export const RESTART = '/v1/system/restart';
export const FIELD = 'errors.ring_size';
// An accepted restart ends the process only after a short delay, so the status is read again after this pause.
export const SETTLE_MS = 5000;

const parse = text => { try { return JSON.parse(text); } catch { return null; } };

export async function exercise(ports) {
  const readStatus = () => ports.request(STATUS, { as: 'peer' });
  const baseline = { status: await readStatus() };
  const value = (await ports.request('/v1/settings/revisions/' + baseline.status.saved_revision, { as: 'peer' })).document?.errors?.ring_size ?? null;
  const target = (value ?? 100) + 1;
  const saved = await ports.request('/v1/settings', { as: 'operator', method: 'PATCH',
    body: { scope: 'global', expected_revision: baseline.status.saved_revision, changes: { [FIELD]: target } } });
  await ports.request('/v1/settings/revisions/' + saved.saved_revision + '/activate', { as: 'operator', method: 'POST' });
  // What the second operator sees: the restart status and the content of the saved revision.
  const look = async () => {
    const status = await readStatus();
    const revision = await ports.request('/v1/settings/revisions/' + saved.saved_revision, { as: 'peer' });
    return { status, value: revision.document?.errors?.ring_size ?? null };
  };
  const pending = await look();
  const run = await ports.cli(['system', 'restart', '--wait', '--json']);
  // An Engine that ended itself cannot answer: that is an observation too, not a lost result.
  const reopen = () => look().catch(error => ({ unreachable: String(error.message) }));
  const reopened = await reopen();
  await ports.wait(SETTLE_MS);
  const settled = await reopen();
  return { baseline: { ...baseline, value }, saved: saved.saved_revision, target, pending,
    cli: { exit: run.exit, stdout: String(run.stdout).slice(0, 1000), stderr: String(run.stderr).slice(0, 400), calls: run.calls },
    reopened, settled };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The journey's starting state: an unsupervised Engine with a saved revision that waits for a restart.
function pendingProblems({ baseline, saved, target, pending }) {
  const problems = [];
  const { status } = pending;
  if (status.restart_supervised !== false) problems.push('the Engine is declared supervised before the restart request');
  if (status.saved_revision !== saved || saved <= baseline.status.saved_revision)
    problems.push(`the second operator reads saved revision ${status.saved_revision} instead of the new revision ${saved}`);
  if (status.active_revision !== baseline.status.active_revision || status.activation_status !== 'restart_required' || !same(status.pending_restart_fields, [FIELD]))
    problems.push(`the saved revision does not wait for a restart: ${JSON.stringify(status)}`);
  if (pending.value !== target) problems.push(`the saved revision holds ${FIELD} ${pending.value} instead of ${target}`);
  return problems;
}

function refusalProblems({ exit, stdout, calls }) {
  const problems = [];
  const sent = calls.filter(call => call.method === 'POST' && call.path === RESTART);
  if (sent.length !== 1) problems.push(`the CLI sent ${sent.length} restart requests instead of 1`);
  for (const call of sent) if (call.status !== 409 || call.code !== 'not_supervised')
    problems.push(`the restart request answered HTTP ${call.status} ${JSON.stringify(call.code ?? null)} instead of 409 "not_supervised"`);
  if (!Number.isInteger(exit) || exit === 0) problems.push(`the refused CLI restart exited ${exit}`);
  const printed = parse(stdout);
  if (printed?.accepted !== false || printed?.code !== 'not_supervised')
    problems.push(`the CLI printed ${JSON.stringify(stdout.slice(0, 200))} instead of a not_supervised refusal`);
  return problems;
}

function changeProblems(before, after, when) {
  if (after.unreachable) return [`the status could not be reopened ${when} the restart request: ${after.unreachable}`];
  const problems = [];
  for (const field of ['boot_id', 'started_at', 'saved_revision', 'active_revision', 'activation_status', 'restart_supervised', 'pending_restart_fields'])
    if (!same(before.status[field], after.status[field]))
      problems.push(`${field} changed ${when} the restart request: ${JSON.stringify(before.status[field])} became ${JSON.stringify(after.status[field])}`);
  if (before.value !== after.value) problems.push(`the saved ${FIELD} changed ${when} the restart request: ${before.value} became ${after.value}`);
  return problems;
}

export function judge(observation) {
  const problems = [
    ...pendingProblems(observation),
    ...refusalProblems(observation.cli),
    ...changeProblems(observation.pending, observation.reopened, 'right after'),
    ...changeProblems(observation.pending, observation.settled, SETTLE_MS + ' ms after'),
  ];
  return problems.length
    ? { status: 'failed', expected, actual: problems.join('; '), observation }
    : { status: 'passed', expected, observation };
}
