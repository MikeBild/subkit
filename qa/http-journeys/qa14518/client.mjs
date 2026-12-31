// QA-14518: the asynchronous HTTP dispatch client, run twice as a process of its own.
//   node client.mjs dispatch <receipts file>   sends every job, stores the receipts in the file and ends
//   node client.mjs collect <receipts file>    knows only the file: polls the stored execution IDs until they are
//                                              terminal, reads the results, repeats the first job, lists the runs
// The request (with the API key) arrives on stdin, never in the arguments; the report leaves as JSON on stdout.
// `dispatch` and `collect` do I/O only through `io`: call(path, {method, body}), save(value), load(), wait(ms).
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const TERMINAL = new Set(['succeeded', 'failed', 'aborted', 'cancelled', 'timed_out', 'expired']);
// The client is bounded: it gives up on a run after 60 seconds.
const POLLS = 120;
const POLL_MS = 500;

export async function dispatch(io, {jobs}) {
  const receipts = [];
  for (const job of jobs) {
    const {status, body} = await io.call('/v1/executions', {method: 'POST', body: job});
    receipts.push({job, http: status, code: body?.code ?? null, execution_id: body?.execution_id ?? null, status: body?.status ?? null});
  }
  await io.save(receipts);
  return {receipts: receipts.map(({job, ...receipt}) => receipt)};
}

async function settled(io, id, step) {
  let run;
  const statuses = [];
  for (let attempt = 0; attempt < POLLS; attempt++) {
    run = await io.call('/v1/executions/' + id);
    const status = run.body?.status ?? null;
    if (statuses.at(-1) !== status) statuses.push(status);
    if (run.status !== 200 || TERMINAL.has(status)) break;
    await io.wait(POLL_MS);
  }
  const steps = await io.call('/v1/executions/' + id + '/steps');
  const row = steps.body?.items?.find(item => item.step_key === step);
  return {
    http: run.status, code: run.body?.code ?? null, id: run.body?.id ?? null, status: run.body?.status ?? null, statuses,
    step: {http: steps.status, status: row?.status ?? null, output: row?.output_preview ?? null},
  };
}

export async function collect(io, {workflow_id, step}) {
  const receipts = await io.load();
  const runs = [];
  for (const receipt of receipts) runs.push(await settled(io, receipt.execution_id, step));
  const again = await io.call('/v1/executions', {method: 'POST', body: receipts[0].job});
  const replay = {
    http: again.status, code: again.body?.code ?? null, execution_id: again.body?.execution_id ?? null,
    idempotent_replay: again.body?.idempotent_replay ?? null,
  };
  const list = await io.call('/v1/executions?' + new URLSearchParams({workflow_id, limit: '50'}));
  return {runs, replay, listed: {http: list.status, code: list.body?.code ?? null, ids: (list.body?.items ?? []).map(row => row.id)}};
}

async function main([mode, file]) {
  const {base, key, ...request} = JSON.parse(readFileSync(0, 'utf8'));
  const http = [];
  const io = {
    call: async (path, {method = 'GET', body} = {}) => {
      const response = await fetch(base + path, {
        method, signal: AbortSignal.timeout(30000), body: body && JSON.stringify(body),
        headers: {authorization: 'Bearer ' + key, 'x-subkit-environment': 'dev', ...(body ? {'content-type': 'application/json'} : {})},
      });
      http.push({method, path: path.split('?')[0], as: 'client-' + mode, status: response.status});
      return {status: response.status, body: await response.json().catch(() => null)};
    },
    save: value => writeFileSync(file, JSON.stringify(value), {mode: 0o600}),
    load: () => JSON.parse(readFileSync(file, 'utf8')),
    wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
  };
  let report;
  try {
    report = await {dispatch, collect}[mode](io, request);
  } catch (error) {
    report = {error: String(error.message)};
    process.exitCode = 1;
  }
  process.stdout.write(JSON.stringify({pid: process.pid, http, ...report}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
