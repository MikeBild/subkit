// QA-14520 doctor journey. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.login()               `subkit login` with the operator's key: saves the profile every doctor run uses
//   ports.cli(args)             the signed CLI on that profile, without credentials in its environment:
//                               {exit, stdout, stderr, calls}
//   ports.open(path)            public HTTP without a credential, never throws on a status: {status, body}
//   ports.database(action)      "stop" or "start": only PostgreSQL, nothing else
//   ports.databaseReachable()   whether PostgreSQL accepts a TCP connection
//   ports.engineAlive()         whether the Engine process started at setup still runs
//   ports.now(), ports.wait(ms) the clock

export const ids = ['operator-doctor-identifies-database-behind-live-engine-as-not-ready'];
export const expected = [
  'Doctor identifies a live Engine with a failed database readiness check, advises DATABASE_URL and PostgreSQL, then reopens as reachable after recovery.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const show = value => JSON.stringify(value);
// The Engine notices a stopped or restored database on its own schedule: public readiness is read this long.
export const READY_WAIT_MS = 60000;
const POLL_MS = 500;

async function publicState(ports) {
  const health = await ports.open('/health');
  const ready = await ports.open('/ready');
  return { health: health.status, live: health.body?.status ?? null, ready: ready.status, database: ready.body?.checks?.database ?? null, failing: ready.body?.failing ?? null };
}
async function publicUntil(ports, status) {
  const deadline = Date.parse(ports.now()) + READY_WAIT_MS;
  for (;;) {
    const state = await publicState(ports);
    if (state.ready === status || Date.parse(ports.now()) >= deadline) return state;
    await ports.wait(POLL_MS);
  }
}
async function doctor(ports) {
  const run = await ports.cli(['doctor', '--json']);
  const report = parse(run.stdout);
  const check = report?.checks?.find(row => row.name === 'reachability');
  return { exit: run.exit, stderr: String(run.stderr ?? '').slice(0, 400), overall: report?.overall ?? null, key_set: report?.profile?.api_key_set ?? null,
    reachability: check ? { status: check.status, detail: check.detail ?? '', hint: check.hint ?? '' } : null };
}

async function diagnoseDatabase(ports) {
  const { exit, stderr } = await ports.login();
  const seen = { login: { exit, stderr: String(stderr ?? '').slice(0, 400) } };
  const observe = async (phase, ready) => {
    const reachable = await ports.databaseReachable();
    seen[phase] = { database_reachable: reachable, http: await publicUntil(ports, ready), doctor: await doctor(ports), engine_alive: await ports.engineAlive() };
  };
  await observe('before', 200);
  await ports.database('stop');
  try {
    await observe('outage', 503);
  } finally {
    await ports.database('start');
  }
  await observe('after', 200);
  return seen;
}

function verdictOfDoctor(seen) {
  const problems = [];
  if (seen.login.exit !== 0) problems.push(`subkit login exited ${seen.login.exit}: ${seen.login.stderr}`);
  for (const phase of ['before', 'outage', 'after']) {
    const { http, doctor: run, engine_alive, database_reachable } = seen[phase];
    const down = phase === 'outage';
    const label = { before: 'before the outage', outage: 'during the outage', after: 'after the recovery' }[phase];
    if (database_reachable === down) problems.push(`${label} PostgreSQL ${down ? 'still accepted' : 'did not accept'} connections`);
    if (!engine_alive) problems.push(`${label} the Engine process no longer ran`);
    if (http.health !== 200 || http.live !== 'ok') problems.push(`${label} public health read as HTTP ${http.health} ${show(http.live)} instead of 200 "ok"`);
    const ready = down ? [503, 'fail'] : [200, 'pass'];
    if (http.ready !== ready[0] || http.database !== ready[1]) problems.push(`${label} public readiness read as HTTP ${http.ready} database ${show(http.database)} instead of ${ready[0]} ${show(ready[1])}`);
    if (!run.reachability) { problems.push(`${label} doctor --json exited ${run.exit} without a reachability check: ${run.stderr}`); continue; }
    if (run.key_set !== true) problems.push(`${label} doctor did not use the saved operator profile`);
    const { status, detail, hint } = run.reachability;
    if (!down) {
      if (run.exit !== 0 || status !== 'ok') problems.push(`${label} doctor exited ${run.exit} with reachability ${show(status)} instead of 0 "ok": ${detail}`);
      continue;
    }
    if (run.exit !== 2 || status !== 'blocked') problems.push(`${label} doctor exited ${run.exit} with reachability ${show(status)} instead of 2 "blocked"`);
    if (!/\blive=ok\b/.test(detail)) problems.push(`${label} doctor did not identify the Engine as live: ${detail}`);
    if (!/\bdatabase=fail\b/.test(detail)) problems.push(`${label} doctor did not name the failed database readiness check: ${detail}`);
    if (!hint.includes('DATABASE_URL') || !hint.includes('PostgreSQL')) problems.push(`${label} doctor did not advise DATABASE_URL and PostgreSQL: ${show(hint)}`);
  }
  return problems;
}

export const exercise = (index, ports) => [diagnoseDatabase][index](ports);

export function judge(index, seen) {
  const problems = [verdictOfDoctor][index](seen);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), seen }
    : { status: 'passed', expected: expected[index], actual: expected[index], seen };
}
