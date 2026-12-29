// QA-14506 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as})                          the signed CLI as "owner" (the workflow operator and synthetic
//                                                  writer, default) or as the separately invited administrator
//                                                  "reader" with their own key, through the recording proxy:
//                                                  {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as, method, body, headers}) HTTP as "owner" or "reader"; throws on a non-2xx answer
//   ports.probe(path, {as, method, body, headers})   HTTP that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.principals                               {owner, ownerKey, reader}: user and API-key IDs
//   ports.now()                                    the current instant as an ISO string
//   ports.wait(ms)                                 waits
//   ports.execution(id)                            claims an execution started inside the case
export const ids = [
  'execution-idempotent-replay-crosses-cli-and-http',
  'execution-stats-groups-start-channels-without-double-counting',
  'http-execution-stats-isolate-known-runs-by-window',
  'http-execution-stats-local-calendar-date-crosses-utc-midnight',
];
export const expected = [
  'A key first used in a direct HTTP call replays the original execution when sent by the CLI, and only one run exists.',
  'Statistics group two CLI and one direct API run without duplication; the per-channel counts reconcile with the reopened executions.',
  'A window beginning between the first and second runs and ending between the second and third counts only the second run.',
  'A daily report places one run under the requested local calendar date, even when that date differs from UTC, without changing the count.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const sorted = values => [...values].sort();
const same = (left, right) => JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
const show = value => JSON.stringify(value);
const itemsOf = body => Array.isArray(body?.items) ? body.items : Array.isArray(body) ? body : [];
const iso = ms => new Date(ms).toISOString();
const TERMINAL = new Set(['succeeded', 'failed', 'aborted', 'cancelled', 'canceled', 'timed_out', 'expired']);

// A saved workflow with one deterministic transform step.
export const MARKER = 'qa14506 journey fixture';
export const definition = (name, slug) => ({
  name, slug,
  steps: [{ id: 'report', kind: 'transform', language: 'javascript', expression: `return { marker: ${JSON.stringify(MARKER)} };` }],
});

// An approval is a human act: it goes through the owner's Cockpit session.
async function approve(ports, created, max_runs) {
  const preview = await ports.request('/v1/workflows/' + created.id + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
  await ports.session('/v1/workflows/' + created.id + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs,
  } });
}

async function createApproved(ports, name, slug, max_runs) {
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition(name, slug) });
  await approve(ports, created, max_runs);
  return created;
}

// The direct API run: the owner's own key, straight over HTTP, as `http-api.en.md` ("Start a run") shows it.
async function startOverHttp(ports, workflowId) {
  const { status, body } = await ports.probe('/v1/executions', { as: 'owner', method: 'POST', headers: { 'x-subkit-environment': 'dev' },
    body: { source: 'saved', workflow_id: workflowId, input: {} } });
  const executionId = body?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  return { channel: 'api', status, executionId, code: body?.code ?? null };
}

async function startThroughCli(ports, workflowId) {
  const run = await ports.cli(['workflows', 'run', workflowId, '--environment', 'dev']);
  const executionId = parse(run.stdout)?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  return { channel: 'cli', ...cliRow(run), executionId };
}

const startFailure = run => run.channel === 'api'
  ? (run.status !== 200 || !run.executionId ? `the direct HTTP start answered HTTP ${run.status} ${run.code ?? ''} without a finished run`.trim() : null)
  : (run.exit !== 0 || !run.executionId ? `workflows run exited ${run.exit} without an execution ID: ${run.stderr}` : null);

// The independent reader reopens a run through their own signed CLI.
async function cliRead(ports, executionId) {
  const run = await ports.cli(['executions', 'get', executionId, '--json'], { as: 'reader' });
  const body = parse(run.stdout);
  return { ...cliRow(run), id: body?.id ?? null, workflow_id: body?.workflow_id ?? null, status: body?.status ?? null,
    request_source: body?.request_source ?? null, started_at: body?.started_at ?? null, finished_at: body?.finished_at ?? null };
}

async function httpRead(ports, executionId) {
  const { status, body } = await ports.probe('/v1/executions/' + executionId, { as: 'reader' });
  return { status, id: body?.id ?? null, workflow_id: body?.workflow_id ?? null, status_of_run: body?.status ?? null,
    request_source: body?.request_source ?? null };
}

const statsPath = params => '/v1/stats/executions?' + new URLSearchParams({ fill: 'none', ...params });

// ---- 1. An idempotency key first used over HTTP replays the run when the CLI sends it ----

export const REPLAY_SLUG = 'qa14506-replay-subject';

async function idempotentReplay(ports) {
  // Two runs are approved, so a second start under the same key would not be hidden by the run cap.
  const subject = await createApproved(ports, 'Synthetic replay subject', REPLAY_SLUG, 2);
  const workflow = { id: subject.id };
  const key = 'qa14506-replay-' + ports.now().replace(/\D/g, '');
  // `http-api.en.md` ("Start a long run in the background"): async with an Idempotency-Key header answers 202.
  const http = await ports.probe('/v1/executions', { as: 'owner', method: 'POST',
    headers: { 'idempotency-key': key, 'x-subkit-environment': 'dev' }, body: { source: 'saved', workflow_id: subject.id, input: {}, async: true } });
  const original = { status: http.status, id: http.body?.execution_id ?? null, replay: http.body?.idempotent_replay ?? null, code: http.body?.code ?? null };
  if (original.id) ports.execution(original.id);
  if (http.status !== 202 || !original.id) return { workflow, key, original };
  // The background run settles before the CLI sends the same key, environment and input again.
  let settled = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    settled = await httpRead(ports, original.id);
    if (TERMINAL.has(settled.status_of_run)) break;
    await ports.wait(500);
  }
  const run = await ports.cli(['workflows', 'run', subject.id, '--idempotency-key', key, '--input', '{}', '--environment', 'dev']);
  const out = parse(run.stdout);
  const replay = { ...cliRow(run), id: out?.execution_id ?? null, replay: out?.idempotent_replay ?? null };
  if (replay.id && replay.id !== original.id) ports.execution(replay.id);
  // Independent channels: the reader's HTTP history and their own CLI list and reopen.
  const history = await ports.probe('/v1/executions?' + new URLSearchParams({ workflow_id: subject.id, limit: '100' }), { as: 'reader' });
  const listed = await ports.cli(['executions', 'list', '--limit', '100', '--json'], { as: 'reader' });
  const rows = itemsOf(parse(listed.stdout));
  return {
    workflow, key, original, settled, replay,
    history: { status: history.status, ids: sorted(itemsOf(history.body).map(row => row.id)) },
    readerList: { ...cliRow(listed), ids: sorted(rows.filter(row => row.workflow_id === subject.id).map(row => row.id)) },
    reopened: { http: await httpRead(ports, original.id), cli: await cliRead(ports, original.id) },
  };
}

function verdictOfIdempotentReplay(seen) {
  const { workflow, original, replay, history, readerList, reopened } = seen;
  if (original.status !== 202 || !original.id)
    return [`the direct HTTP start with an Idempotency-Key answered HTTP ${original.status} ${original.code ?? ''} without a queued run`.trim()];
  const problems = [];
  if (replay.exit !== 0) problems.push(`workflows run --idempotency-key exited ${replay.exit}: ${replay.stderr}`);
  else {
    if (replay.id !== original.id) problems.push(`the CLI replay answered execution ${show(replay.id)} instead of the original ${original.id}`);
    if (replay.replay !== true) problems.push(`the CLI replay answered idempotent_replay ${show(replay.replay)} instead of true`);
  }
  if (history.status !== 200) problems.push(`the reader read the workflow's history as HTTP ${history.status}`);
  else if (!same(history.ids, [original.id])) problems.push(`the workflow's history holds ${show(history.ids)} instead of only the original run ${original.id}`);
  if (readerList.exit !== 0) problems.push(`the reader's executions list exited ${readerList.exit}: ${readerList.stderr}`);
  else if (!same(readerList.ids, [original.id])) problems.push(`the reader's executions list shows ${show(readerList.ids)} for the workflow instead of only the original run ${original.id}`);
  if (reopened.http.status !== 200 || reopened.http.id !== original.id || reopened.http.workflow_id !== workflow.id)
    problems.push(`the reader reopened the original run as HTTP ${reopened.http.status} with ID ${show(reopened.http.id)} and workflow ${show(reopened.http.workflow_id)}`);
  if (reopened.cli.exit !== 0) problems.push(`the reader's executions get ${original.id} exited ${reopened.cli.exit}: ${reopened.cli.stderr}`);
  else if (reopened.cli.id !== original.id || reopened.cli.workflow_id !== workflow.id)
    problems.push(`the reader's executions get showed ID ${show(reopened.cli.id)} and workflow ${show(reopened.cli.workflow_id)} instead of the original run of ${workflow.id}`);
  return problems;
}

// ---- 2. Statistics grouped by launch channel reconcile with the reopened runs ----

export const CHANNEL_SLUG = 'qa14506-channel-subject';

async function channelStats(ports) {
  const subject = await createApproved(ports, 'Synthetic channel statistics subject', CHANNEL_SLUG, 3);
  const workflow = { id: subject.id };
  const from = iso(Date.parse(ports.now()) - 60000);
  const runs = [await startOverHttp(ports, subject.id), await startThroughCli(ports, subject.id), await startThroughCli(ports, subject.id)];
  const to = iso(Date.parse(ports.now()) + 60000);
  if (runs.some(startFailure)) return { workflow, runs };
  const stats = await ports.probe(statsPath({ from, to, bucket: 'hour', group_by: 'request_source', workflow_id: subject.id }), { as: 'reader' });
  const groups = Array.isArray(stats.body?.groups) ? stats.body.groups : [];
  const reopened = [];
  for (const run of runs) reopened.push({ id: run.executionId, http: await httpRead(ports, run.executionId), cli: await cliRead(ports, run.executionId) });
  return {
    workflow, runs, window: { from, to }, reopened,
    stats: { status: stats.status, total: stats.body?.totals?.executions?.count ?? null,
      groups: groups.map(group => ({ request_source: group.key?.request_source ?? null, executions: group.totals?.executions ?? null })) },
  };
}

export const tally = values => values.reduce((counts, value) => ({ ...counts, [value]: (counts[value] ?? 0) + 1 }), {});

function verdictOfChannelStats(seen) {
  const { workflow, runs, reopened, stats } = seen;
  const failed = runs.map(startFailure).find(Boolean);
  if (failed) return [failed];
  const problems = [];
  const ids = runs.map(run => run.executionId);
  if (new Set(ids).size !== ids.length) problems.push(`the three starts share execution IDs ${show(ids)}`);
  for (const [index, row] of reopened.entries()) {
    const channel = runs[index].channel;
    if (row.http.status !== 200 || row.http.id !== row.id) problems.push(`the reader reopened the ${channel} run ${row.id} as HTTP ${row.http.status} with ID ${show(row.http.id)}`);
    else {
      if (row.http.request_source !== channel) problems.push(`the ${channel} run ${row.id} records launch channel ${show(row.http.request_source)} instead of ${channel}`);
      if (row.http.workflow_id !== workflow.id) problems.push(`the ${channel} run ${row.id} belongs to workflow ${show(row.http.workflow_id)} instead of ${workflow.id}`);
    }
    if (row.cli.exit !== 0) problems.push(`the reader's executions get ${row.id} exited ${row.cli.exit}: ${row.cli.stderr}`);
    else if (row.cli.id !== row.id || row.cli.workflow_id !== workflow.id) problems.push(`the reader's executions get ${row.id} showed ID ${show(row.cli.id)} and workflow ${show(row.cli.workflow_id)}`);
    else if (row.cli.request_source !== null && row.cli.request_source !== channel) problems.push(`the reader's executions get ${row.id} shows launch channel ${show(row.cli.request_source)} instead of ${channel}`);
  }
  if (stats.status !== 200) return [...problems, `the reader requested the statistics grouped by request_source as HTTP ${stats.status}`];
  const keys = stats.groups.map(group => group.request_source);
  if (new Set(keys).size !== keys.length) problems.push(`the statistics list the launch channels ${show(keys)} more than once`);
  const counts = Object.fromEntries(stats.groups.map(group => [group.request_source, group.executions]));
  const want = { api: 1, cli: 2 };
  if (show(Object.entries(counts).sort()) !== show(Object.entries(want).sort())) problems.push(`the statistics count ${show(counts)} per launch channel instead of ${show(want)}`);
  if (stats.total !== 3) problems.push(`the statistics total ${show(stats.total)} runs instead of 3`);
  const recorded = tally(reopened.map(row => row.http.request_source));
  if (show(Object.entries(counts).sort()) !== show(Object.entries(recorded).sort()))
    problems.push(`the per-channel counts ${show(counts)} do not reconcile with the reopened runs ${show(recorded)}`);
  return problems;
}

// ---- 3. A narrow statistics window counts only the run inside it ----

export const WINDOW_SLUG = 'qa14506-window-subject';
// Runs are spaced so the window edges sit well clear of every run's start and end.
export const GAP_MS = 1500;

// The window starts between the end of the first run and the start of the second, and ends between the
// end of the second and the start of the third; a missing end falls back to the run's start.
export function innerWindow(reads) {
  const at = value => Date.parse(value);
  const end = read => at(read.finished_at ?? read.started_at);
  return { from: iso(Math.floor((end(reads[0]) + at(reads[1].started_at)) / 2)), to: iso(Math.floor((end(reads[1]) + at(reads[2].started_at)) / 2)) };
}

async function windowIsolation(ports) {
  const subject = await createApproved(ports, 'Synthetic statistics window subject', WINDOW_SLUG, 3);
  const workflow = { id: subject.id };
  const from = iso(Date.parse(ports.now()) - 60000);
  const runs = [];
  for (let index = 0; index < 3; index++) {
    if (index) await ports.wait(GAP_MS);
    runs.push(await startOverHttp(ports, subject.id));
  }
  const to = iso(Date.parse(ports.now()) + 60000);
  if (runs.some(startFailure)) return { workflow, runs };
  // Independent channel: the reader reads each run through their own signed CLI.
  const reads = [];
  for (const run of runs) reads.push({ ...(await cliRead(ports, run.executionId)), executionId: run.executionId });
  if (reads.some(read => read.exit !== 0 || !Number.isFinite(Date.parse(read.started_at)))) return { workflow, runs, reads };
  const inner = innerWindow(reads);
  const read = async window => {
    const { status, body } = await ports.probe(statsPath({ ...window, bucket: 'hour', workflow_id: subject.id }), { as: 'reader' });
    return { status, count: body?.totals?.executions?.count ?? null, by_status: body?.totals?.executions?.by_status ?? null };
  };
  return { workflow, runs, reads, window: { from, to }, inner, broad: await read({ from, to }), narrow: await read(inner) };
}

function verdictOfWindowIsolation(seen) {
  const { runs, reads, inner, broad, narrow } = seen;
  const failed = runs.map(startFailure).find(Boolean);
  if (failed) return [failed];
  const unread = reads.find(read => read.exit !== 0 || !Number.isFinite(Date.parse(read.started_at)));
  if (unread) return [`the reader's executions get ${unread.executionId} exited ${unread.exit} without a start time: ${unread.stderr}`];
  const problems = [];
  for (const [index, read] of reads.entries())
    if (read.id !== runs[index].executionId) problems.push(`the reader's executions get ${runs[index].executionId} showed ID ${show(read.id)}`);
  const ordered = Date.parse(inner.from) < Date.parse(reads[1].started_at) && Date.parse(inner.to) > Date.parse(reads[1].finished_at ?? reads[1].started_at)
    && Date.parse(inner.from) > Date.parse(reads[0].finished_at ?? reads[0].started_at) && Date.parse(inner.to) < Date.parse(reads[2].started_at);
  if (!ordered) problems.push(`the three runs read back overlapping: ${show(reads.map(read => [read.started_at, read.finished_at]))}`);
  if (broad.status !== 200) problems.push(`the reader requested the broad window as HTTP ${broad.status}`);
  else if (broad.count !== 3) problems.push(`the broad window counts ${show(broad.count)} runs instead of all 3`);
  if (narrow.status !== 200) problems.push(`the reader requested the window ${inner.from} to ${inner.to} as HTTP ${narrow.status}`);
  else {
    if (narrow.count !== 1) problems.push(`the window ${inner.from} to ${inner.to} counts ${show(narrow.count)} runs instead of only the second run`);
    const want = { [reads[1].status]: 1 };
    if (narrow.count === 1 && show(narrow.by_status) !== show(want)) problems.push(`the window ${inner.from} to ${inner.to} counts ${show(narrow.by_status)} instead of the second run's ${show(want)}`);
  }
  return problems;
}

// ---- 4. A daily report places the run under the requested local calendar date ----

export const CALENDAR_SLUG = 'qa14506-calendar-subject';

export function localDate(instant, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// Pacific/Honolulu (UTC-10) has another date than UTC before 10:00 UTC; from 10:00 UTC on, Pacific/Kiritimati
// (UTC+14) has. The zone that differs from UTC at the run's start is the one the journey asks for.
export const zoneFor = startedAt => localDate(startedAt, 'Pacific/Honolulu') !== localDate(startedAt, 'UTC') ? 'Pacific/Honolulu' : 'Pacific/Kiritimati';

// A daily bucket is labelled by the calendar date its `ts` names. The report writes the start of the local day
// in the requested zone as a wall-clock timestamp (`2026-11-25T00:00:00.000Z` for 25 November in
// Pacific/Honolulu), so the date is the first ten characters; reading the label as a UTC instant and converting
// it would shift every non-UTC day by the zone's offset.
export const bucketDate = ts => String(ts).slice(0, 10);

async function calendarDate(ports) {
  const subject = await createApproved(ports, 'Synthetic calendar subject', CALENDAR_SLUG, 1);
  const workflow = { id: subject.id };
  const run = await startOverHttp(ports, subject.id);
  const to = iso(Date.parse(ports.now()) + 60000);
  if (startFailure(run)) return { workflow, run };
  const read = await cliRead(ports, run.executionId);
  if (read.exit !== 0 || !Number.isFinite(Date.parse(read.started_at))) return { workflow, run, read };
  const zone = zoneFor(read.started_at);
  const from = iso(Date.parse(read.started_at) - 60000);
  const daily = async tz => {
    const { status, body } = await ports.probe(statsPath({ from, to, bucket: 'day', tz, workflow_id: subject.id }), { as: 'reader' });
    const groups = Array.isArray(body?.groups) ? body.groups : [];
    return { status, tz: body?.tz ?? null, count: body?.totals?.executions?.count ?? null,
      buckets: groups.flatMap(group => (group.buckets ?? []).map(bucket => ({ ts: bucket.ts, executions: bucket.executions }))) };
  };
  return { workflow, run, read, zone, window: { from, to },
    expectedDates: { UTC: localDate(read.started_at, 'UTC'), [zone]: localDate(read.started_at, zone) },
    utc: await daily('UTC'), local: await daily(zone) };
}

function verdictOfCalendarDate(seen) {
  const { run, read, zone, expectedDates, utc, local } = seen;
  const failed = startFailure(run);
  if (failed) return [failed];
  if (read.exit !== 0 || !Number.isFinite(Date.parse(read.started_at)))
    return [`the reader's executions get ${run.executionId} exited ${read.exit} without a start time: ${read.stderr}`];
  const problems = [];
  if (read.id !== run.executionId) problems.push(`the reader's executions get ${run.executionId} showed ID ${show(read.id)}`);
  if (expectedDates.UTC === expectedDates[zone]) problems.push(`the run's start ${read.started_at} has the same date in UTC and ${zone}`);
  for (const [tz, report] of [['UTC', utc], [zone, local]]) {
    if (report.status !== 200) { problems.push(`the reader requested the daily report in ${tz} as HTTP ${report.status}`); continue; }
    if (report.tz !== tz) problems.push(`the daily report requested in ${tz} answers tz ${show(report.tz)}`);
    if (report.count !== 1) problems.push(`the daily report in ${tz} counts ${show(report.count)} runs instead of 1`);
    const days = report.buckets.filter(bucket => bucket.executions).map(bucket => [bucketDate(bucket.ts), bucket.executions]);
    const want = [[expectedDates[tz], 1]];
    if (show(days) !== show(want)) problems.push(`the daily report in ${tz} places the run under ${show(days)} instead of ${show(want)} (buckets ${show(report.buckets.map(bucket => bucket.ts))})`);
  }
  return problems;
}

export async function exercise(index, ports) {
  return [idempotentReplay, channelStats, windowIsolation, calendarDate][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfIdempotentReplay, verdictOfChannelStats, verdictOfWindowIsolation, verdictOfCalendarDate][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
