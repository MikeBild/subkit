// UI-27 cli journey. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args)                               the signed CLI as the workspace owner, through the recording
//                                                 proxy: {exit, stdout, stderr, calls: [{method, path, status, code?}]}
//   ports.request(path, {as, method, body})       HTTP as "owner" or as the separately invited "reader";
//                                                 throws on a non-2xx answer
//   ports.probe(path, {as})                       HTTP GET that answers {status, body} whatever the status
//   ports.now()                                   the current time in unix milliseconds
export const ids = ['cli-runtime-log-window-recovers-after-limit-overflow'];
export const expected = [
  'Limit 2001 receives HTTP 400 bad_request and returns no log entries. Limit 2000 returns the controlled retained HTTP log entry, which an independent administrator can read back.',
];

export const LOGS = '/v1/diagnostics/logs';
export const LIMIT_REFUSED = 2001;
export const LIMIT_ALLOWED = 2000;
const MODULE = 'http';
const ACTION = 'request.completed';

const fixture = slug => ({ slug, name: slug, steps: [{ id: 'marker', kind: 'transform', language: 'javascript',
  expression: 'return { marker: ' + JSON.stringify(slug) + ' };' }] });

// Every non-empty stdout line of `logs --json` must be one NDJSON log entry.
function parseWindow(stdout) {
  const lines = String(stdout ?? '').split('\n').filter(line => line.trim() !== '');
  const entries = [], unreadable = [];
  for (const line of lines) {
    try {
      const value = JSON.parse(line);
      if (value && typeof value === 'object' && typeof value.ts === 'number') entries.push(value);
      else unreadable.push(line.slice(0, 120));
    } catch { unreadable.push(line.slice(0, 120)); }
  }
  return { printed: lines.length, entries, unreadable };
}

const summary = entry => entry ? { ts: entry.ts, level: entry.level, module: entry.module ?? null, action: entry.action ?? null,
  path: entry.fields?.path ?? null, status: entry.fields?.status ?? null } : null;
const controlledIn = (entries, path) => summary(entries.find(entry =>
  entry.module === MODULE && entry.action === ACTION && entry.fields?.path === path));
const logCalls = calls => (calls ?? []).filter(call => call.path === LOGS);

async function logWindow(ports) {
  // The controlled request: one owner read of a synthetic workflow, retained as an http.request.completed entry.
  const workflow = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: fixture('ui27-log-window-limit') });
  const path = '/v1/workflows/' + workflow.id;
  const since = ports.now() - 1;
  await ports.request(path, { as: 'owner' });
  const args = limit => ['logs', '--module', MODULE, '--action', ACTION, '--since', String(since), '--limit', String(limit), '--json'];
  const query = limit => LOGS + '?' + new URLSearchParams({ since: String(since), limit: String(limit), module: MODULE, action: ACTION });

  const refusedCli = await ports.cli(args(LIMIT_REFUSED));
  const refusedReader = await ports.probe(query(LIMIT_REFUSED), { as: 'reader' });
  const recoveredCli = await ports.cli(args(LIMIT_ALLOWED));
  const recoveredReader = await ports.probe(query(LIMIT_ALLOWED), { as: 'reader' });

  const refusedWindow = parseWindow(refusedCli.stdout);
  const recoveredWindow = parseWindow(recoveredCli.stdout);
  const readerEntries = Array.isArray(recoveredReader.body?.entries) ? recoveredReader.body.entries : [];
  return {
    controlled: { workflow: workflow.id, path, since },
    refused: {
      cli: { exit: refusedCli.exit, printed: refusedWindow.printed, stderr: String(refusedCli.stderr ?? '').slice(0, 400), calls: logCalls(refusedCli.calls) },
      reader: { status: refusedReader.status, code: refusedReader.body?.code ?? null,
        entries: Array.isArray(refusedReader.body?.entries) ? refusedReader.body.entries.length : 0 },
    },
    recovered: {
      cli: { exit: recoveredCli.exit, printed: recoveredWindow.printed, unreadable: recoveredWindow.unreadable.slice(0, 3),
        stderr: String(recoveredCli.stderr ?? '').slice(0, 400), calls: logCalls(recoveredCli.calls), entry: controlledIn(recoveredWindow.entries, path) },
      reader: { status: recoveredReader.status, code: recoveredReader.body?.code ?? null, entries: readerEntries.length,
        entry: controlledIn(readerEntries, path) },
    },
  };
}

function refusalProblems(channel, status, code) {
  if (status === 400 && code === 'bad_request') return [];
  if (status === 400) return [`limit ${LIMIT_REFUSED} answered ${channel} HTTP 400 ${JSON.stringify(code)} instead of 400 bad_request`];
  return [`limit ${LIMIT_REFUSED} answered ${channel} HTTP ${status ?? 'nothing'} instead of 400 bad_request`];
}

function verdictOfLogWindow(seen) {
  const problems = [];
  const { refused, recovered } = seen;
  // Limit 2001: refused with 400 bad_request on both channels, and no entry anywhere.
  if (refused.cli.calls.length !== 1) problems.push(`the refused CLI request sent ${refused.cli.calls.length} log window requests instead of 1`);
  for (const call of refused.cli.calls) problems.push(...refusalProblems('the CLI', call.status, call.code));
  if (refused.cli.exit === 0) problems.push('the refused CLI request exited 0');
  if (refused.cli.printed !== 0) problems.push(`the refused CLI request printed ${refused.cli.printed} rows`);
  problems.push(...refusalProblems('the reader', refused.reader.status, refused.reader.code));
  if (refused.reader.entries !== 0) problems.push(`the reader's refused answer carried ${refused.reader.entries} log entries`);
  // Limit 2000: the controlled entry through the CLI, and the same entry for the independent administrator.
  if (recovered.cli.calls.length !== 1) problems.push(`the limit ${LIMIT_ALLOWED} CLI request sent ${recovered.cli.calls.length} log window requests instead of 1`);
  for (const call of recovered.cli.calls)
    if (call.status !== 200) problems.push(`limit ${LIMIT_ALLOWED} answered the CLI HTTP ${call.status} ${call.code ?? ''}`.trim());
  if (recovered.cli.exit !== 0) problems.push(`the limit ${LIMIT_ALLOWED} CLI request exited ${recovered.cli.exit}: ${recovered.cli.stderr}`);
  if (recovered.cli.unreadable.length) problems.push(`the limit ${LIMIT_ALLOWED} CLI request printed lines that are not JSON log entries: ${JSON.stringify(recovered.cli.unreadable[0])}`);
  if (!recovered.cli.entry) problems.push(`the limit ${LIMIT_ALLOWED} CLI window lacks the controlled entry ${seen.controlled.path}`);
  if (recovered.reader.status !== 200) problems.push(`limit ${LIMIT_ALLOWED} answered the reader HTTP ${recovered.reader.status} ${recovered.reader.code ?? ''}`.trim());
  if (!recovered.reader.entry) problems.push(`the reader's limit ${LIMIT_ALLOWED} window lacks the controlled entry ${seen.controlled.path}`);
  else if (recovered.cli.entry && (recovered.reader.entry.ts !== recovered.cli.entry.ts || recovered.reader.entry.path !== recovered.cli.entry.path))
    problems.push(`the reader read back a different entry (${JSON.stringify(recovered.reader.entry)}) than the CLI (${JSON.stringify(recovered.cli.entry)})`);
  return problems;
}

export async function exercise(index, ports) {
  return [logWindow][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfLogWindow][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
