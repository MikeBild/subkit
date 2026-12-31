// QA-14518 http journeys. `exercise` does I/O only through injected ports and records what it saw; `judge` is the
// pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body, headers})  Engine JSON HTTP as a named principal: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in browser session (human approvals): {status, body}
//   ports.raw(path, {as, method, bytes, headers})  raw bytes to an upload slot: {status, code}
//   ports.download(path)                           a GET in the reader's browser session (an API-key download waits
//                                                  for an Egress approval): {status, code, text}
//   ports.client(mode, request)                    runs client.mjs ("dispatch" or "collect") in a process of its own
//                                                  and waits for its end: {pid, exit, ...what the client reports}
//   ports.execution(id)                            claims an execution started inside the case
// Principals: "owner" (writes every fixture), "reader" (an invited member, the independent file readback) and
// "reviewer" (an invited administrator, the independent run readback).
import {createHash, randomUUID} from 'node:crypto';

export const ids = [
  'finance-retains-decimal-cent-above-javascript-integer-range',
  'half-even-reconcile-mixed-statement',
  'http-async-reconnect-retrieve-two-terminal-dispatch-results',
  'http-file-batch-mixed-slot-map',
];
export const expected = [
  'The adjustment adds exactly one cent to an integer-range decimal balance and keeps an ordinary cent adjustment exact.',
  'Half-even rounding yields 24.44. The matching statement is approved; 24.43 stays open for review with a difference of 0.01.',
  'HTTP 202 returns distinct IDs. After reconnecting, the correct two completed results can be retrieved, and a replay does not create a third run.',
  'apps/engine/src/api/files-schemas.ts:130-147; apps/engine/src/http/routes/files.ts:228-248. A mixed batch maps each input position to its existing file or a separate upload grant for new bytes.',
];

const show = value => JSON.stringify(value);
const same = (left, right) => show(left) === show(right);
const sha = text => createHash('sha256').update(text).digest('hex');
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const answered = (what, seen) => `${what} answered HTTP ${seen.http} ${seen.code ?? ''}`.trim();
const dev = {'x-subkit-environment': 'dev'};

// ---- Shared steps ----

// One principal's view of a stored run and the output of one of its steps.
async function openedRun(ports, as, executionId, step) {
  const run = await ports.call('/v1/executions/' + executionId, {as});
  const steps = await ports.call('/v1/executions/' + executionId + '/steps', {as});
  const row = steps.body?.items?.find(item => item.step_key === step);
  return {
    http: run.status, code: run.body?.code ?? null, id: run.body?.id ?? null, status: run.body?.status ?? null,
    workflow_id: run.body?.workflow_id ?? null, version_id: run.body?.workflow_version_id ?? null,
    authority_id: run.body?.execution_authority_id ?? null, input: run.body?.input ?? null,
    step: {http: steps.status, status: row?.status ?? null, output: row?.output_preview ?? null},
  };
}

// Drafts a workflow and approves exactly that version for dev runs. An approval is a human act, so it goes through
// the owner's browser session.
async function approvedWorkflow(ports, definition, max_runs) {
  const draft = await ports.call('/v1/workflows/drafts', {as: 'owner', method: 'POST', body: {definition}});
  if (draft.status !== 201) return {refused: {step: 'drafting the workflow', ...reply(draft)}};
  const {workflow_id, version_id} = draft.body;
  const path = '/v1/workflows/' + workflow_id;
  const preview = await ports.call(`${path}/versions/${version_id}/authority-preview?environment=dev`, {as: 'owner'});
  if (preview.status !== 200) return {refused: {step: 'previewing the approval', ...reply(preview)}};
  const grant = await ports.session(path + '/execution-authorities', {method: 'POST', body: {
    workflow_version_id: version_id, execution_environment: 'dev', expected_manifest_digest: preview.body.digest,
    ...preview.body.suggested_bounds, max_runs, activation: {expected_current_version_id: null},
  }});
  if (grant.status !== 201) return {refused: {step: 'approving the workflow', ...reply(grant)}};
  return {workflow_id, version_id, authority_id: grant.body.id};
}

function problemsOfRun(who, run, executionId, step) {
  if (run.http !== 200) return [answered(`${who} GET /v1/executions/${executionId}`, run)];
  const problems = [];
  if (run.id !== executionId) problems.push(`${who} opened run ${run.id} instead of ${executionId}`);
  if (run.status !== 'succeeded') problems.push(`${who} saw run ${executionId} as ${show(run.status)} instead of "succeeded"`);
  if (run.step.http !== 200 || run.step.status !== 'succeeded')
    problems.push(`${who} saw step ${step} of run ${executionId} as ${show(run.step.status)} (HTTP ${run.step.http}) instead of "succeeded"`);
  return problems;
}

// ---- 1. One cent on a balance beyond the safe integer range ----

// 2^53: the next double is 2 away, so any detour through a JavaScript number loses the cent.
export const LEDGER = {balance: '9007199254740992', ordinary: '25', adjustment: '0.01'};
export const ADJUSTED = {balance: '9007199254740992.01', ordinary: '25.01'};

async function decimalCent(ports) {
  const started = await ports.call('/v1/executions', {as: 'owner', method: 'POST', body: {
    source: 'draft', name: 'QA14518 ledger adjustment', input: LEDGER,
    definition: {
      name: 'QA14518 ledger adjustment',
      steps: [{id: 'adjust', kind: 'transform', language: 'javascript', expression:
        'const p = input.input; return { balance: sk.money.add(p.balance, p.adjustment), ordinary: sk.money.add(p.ordinary, p.adjustment) };'}],
      output_transform: '$scope.adjust.data',
    },
  }});
  const executionId = started.body?.execution_id ?? null;
  const seen = {started: {...reply(started), executionId, status: started.body?.status ?? null, output: started.body?.output ?? null}};
  if (!executionId) return seen;
  ports.execution(executionId);
  seen.reopened = await openedRun(ports, 'reviewer', executionId, 'adjust');
  return seen;
}

function verdictOfDecimalCent(seen) {
  const {started, reopened} = seen;
  if (started.http !== 200 || !started.executionId) return [answered('running the ledger adjustment', started)];
  const problems = [];
  const amounts = (where, value) => {
    for (const field of Object.keys(ADJUSTED))
      if (value?.[field] !== ADJUSTED[field]) problems.push(`${where} holds ${field} ${show(value?.[field] ?? null)} instead of ${show(ADJUSTED[field])}`);
  };
  if (started.status !== 'succeeded') problems.push(`the ledger adjustment ended as ${show(started.status)} instead of "succeeded"`);
  amounts('the start response', started.output);
  const unread = problemsOfRun("the reviewer's", reopened, started.executionId, 'adjust');
  problems.push(...unread);
  if (!unread.length) amounts('the reopened step', reopened.step.output);
  return problems;
}

// ---- 2. Half-even rounding decides two statements ----

// Every posting is a tie at two decimals. Half-even gives 24.50 + 24.52 - 12.34 - 12.36 + 0.12 = 24.44; half-up
// would give 24.45, so the total tells the two rules apart.
export const POSTINGS = ['24.505', '24.515', '-12.345', '-12.355', '0.125'];
export const POSTED = ['24.50', '24.52', '-12.34', '-12.36', '0.12'];
export const STATEMENTS = [
  {batch: 'ST-214', statement: '24.44', variance: '0.00', decision: 'approved'},
  {batch: 'ST-215', statement: '24.43', variance: '0.01', decision: 'open_for_review'},
];
const reconcile = `const p = input.input;
const posted = p.entries.map(value => sk.money.round(value, 2, "halfEven"));
const total = sk.money.round(posted.reduce((sum, value) => sk.money.add(sum, value), "0"), 2, "halfEven");
const variance = sk.money.round(sk.money.sub(total, p.statement), 2, "halfEven");
return { batch: p.batch, posted, total, variance, decision: sk.money.compare(variance, "0") === 0 ? "approved" : "open_for_review" };`;

async function halfEven(ports) {
  const workflow = await approvedWorkflow(ports, {
    name: 'QA14518 statement reconciliation', slug: 'qa14518-statement-reconciliation', input_schema: {type: 'object'},
    steps: [{id: 'reconcile', kind: 'transform', language: 'javascript', expression: reconcile}],
  }, STATEMENTS.length);
  if (workflow.refused) return {workflow};
  const active = await ports.call('/v1/workflows/' + workflow.workflow_id, {as: 'reviewer'});
  const seen = {workflow, active: {...reply(active), version_id: active.body?.current_version_id ?? null}, statements: []};
  for (const {batch, statement} of STATEMENTS) {
    const input = {batch, entries: POSTINGS, statement};
    const started = await ports.call('/v1/executions', {as: 'owner', method: 'POST', headers: dev, body: {
      source: 'saved', workflow_id: workflow.workflow_id, execution_authority_id: workflow.authority_id, input,
      idempotency_key: 'qa14518-' + batch,
    }});
    const executionId = started.body?.execution_id ?? null;
    const row = {batch, input, started: {...reply(started), executionId}};
    seen.statements.push(row);
    if (!executionId) continue;
    ports.execution(executionId);
    row.reopened = await openedRun(ports, 'reviewer', executionId, 'reconcile');
  }
  return seen;
}

function verdictOfHalfEven(seen) {
  const {workflow, active} = seen;
  if (workflow.refused) return [answered(workflow.refused.step, workflow.refused)];
  const problems = [];
  if (active.http !== 200) problems.push(answered("the reviewer's read of the approved workflow", active));
  else if (active.version_id !== workflow.version_id)
    problems.push(`the reviewer saw version ${active.version_id} active instead of the approved ${workflow.version_id}`);
  for (const [index, {batch, variance, decision}] of STATEMENTS.entries()) {
    const {started, reopened, input} = seen.statements[index];
    if (started.http !== 200 || !started.executionId) {
      problems.push(answered(`reconciling ${batch}`, started));
      continue;
    }
    const unread = problemsOfRun(`${batch}: the reviewer's`, reopened, started.executionId, 'reconcile');
    problems.push(...unread);
    if (unread.length) continue;
    if (reopened.version_id !== workflow.version_id || reopened.authority_id !== workflow.authority_id)
      problems.push(`${batch}: the stored run names version ${reopened.version_id} and approval ${reopened.authority_id} instead of ${workflow.version_id} and ${workflow.authority_id}`);
    if (reopened.input?.statement !== input.statement || !same(reopened.input?.entries, input.entries))
      problems.push(`${batch}: the stored run holds input ${show(reopened.input)} instead of ${show(input)}`);
    const want = {batch, posted: POSTED, total: '24.44', variance, decision};
    for (const field of Object.keys(want))
      if (!same(reopened.step.output?.[field], want[field]))
        problems.push(`${batch}: the stored ${field} is ${show(reopened.step.output?.[field] ?? null)} instead of ${show(want[field])}`);
  }
  return problems;
}

// ---- 3. Two asynchronous dispatches survive the client process ----

export const JOBS = [
  {dock: 'dock-a', crates: [3, 4], total: 7},
  {dock: 'dock-b', crates: [6, 7], total: 13},
];

async function asyncReconnect(ports) {
  const workflow = await approvedWorkflow(ports, {
    name: 'QA14518 dock tally', slug: 'qa14518-dock-tally', input_schema: {type: 'object'},
    steps: [{id: 'tally', kind: 'transform', language: 'javascript', expression:
      'const p = input.input; return { dock: p.dock, total: p.crates.reduce((sum, value) => sum + value, 0) };'}],
    // Room for a wrongly started third run: a used-up approval must not hide it.
  }, JOBS.length + 2);
  if (workflow.refused) return {workflow};
  // The first client process stores the two receipts in a file and ends.
  const dispatched = await ports.client('dispatch', {jobs: JOBS.map(({dock, crates}) => ({
    source: 'saved', workflow_id: workflow.workflow_id, execution_authority_id: workflow.authority_id,
    input: {dock, crates}, async: true, idempotency_key: 'qa14518-' + dock,
  }))});
  const receipts = dispatched.receipts ?? [];
  for (const receipt of receipts) if (receipt.execution_id) ports.execution(receipt.execution_id);
  const seen = {workflow, dispatched};
  if (receipts.length !== JOBS.length || receipts.some(receipt => !receipt.execution_id)) return seen;
  // A new process knows nothing but that file: it polls the stored IDs, then repeats the first dispatch.
  seen.collected = await ports.client('collect', {workflow_id: workflow.workflow_id, step: 'tally'});
  // The independent reader lists the workflow's runs after the replay and opens both.
  const listed = await ports.call('/v1/executions?' + new URLSearchParams({workflow_id: workflow.workflow_id, limit: '50'}), {as: 'reviewer'});
  seen.listed = {...reply(listed), ids: (listed.body?.items ?? []).map(row => row.id)};
  seen.reopened = [];
  for (const receipt of receipts) seen.reopened.push(await openedRun(ports, 'reviewer', receipt.execution_id, 'tally'));
  return seen;
}

function verdictOfAsyncReconnect(seen) {
  const {workflow, dispatched, collected, listed, reopened} = seen;
  if (workflow.refused) return [answered(workflow.refused.step, workflow.refused)];
  if (dispatched.exit !== 0) return [`the dispatching client process ended with exit ${dispatched.exit}: ${dispatched.error ?? 'no report'}`];
  const receipts = dispatched.receipts ?? [];
  const problems = JOBS.flatMap(({dock}, index) => receipts[index]?.http === 202 && receipts[index].execution_id
    ? [] : [`${answered(`dispatching ${dock}`, receipts[index] ?? {http: null})} with execution ${receipts[index]?.execution_id ?? null} instead of 202 with an ID`]);
  if (!collected) return problems;
  const wanted = receipts.map(receipt => receipt.execution_id);
  if (new Set(wanted).size !== wanted.length) problems.push(`both dispatches returned the same execution ID ${wanted[0]}`);
  if (collected.exit !== 0) return [...problems, `the reconnecting client process ended with exit ${collected.exit}: ${collected.error ?? 'no report'}`];
  if (collected.pid === dispatched.pid) problems.push(`one process ${collected.pid} both dispatched and collected`);
  for (const [index, {dock, total}] of JOBS.entries()) {
    for (const [who, run] of [["the reconnected client's", collected.runs[index]], ["the reviewer's", reopened[index]]]) {
      const unread = problemsOfRun(`${dock}: ${who}`, run, wanted[index], 'tally');
      problems.push(...unread);
      if (!unread.length && !(run.step.output?.dock === dock && run.step.output?.total === total))
        problems.push(`${dock}: ${who} result is ${show(run.step.output)} instead of ${show({dock, total})}`);
    }
  }
  const {replay} = collected;
  if (replay.http !== 200 && replay.http !== 202) problems.push(answered(`replaying ${JOBS[0].dock}`, replay));
  else if (replay.execution_id !== wanted[0] || replay.idempotent_replay !== true)
    problems.push(`replaying ${JOBS[0].dock} answered execution ${replay.execution_id} with idempotent_replay ${show(replay.idempotent_replay)} instead of ${wanted[0]} with true`);
  for (const [who, list] of [['the reconnected client', collected.listed], ['the reviewer', listed]]) {
    if (list.http !== 200) problems.push(answered(`${who}'s run list after the replay`, list));
    else if (!same([...list.ids].sort(), [...wanted].sort()))
      problems.push(`after the replay ${who} listed ${list.ids.length} runs ${show(list.ids)} instead of exactly ${show(wanted)}`);
  }
  return problems;
}

// ---- 4. A mixed batch maps every position ----

const entryOf = file => ({filename: file.filename, content_type: 'text/plain', size_bytes: Buffer.byteLength(file.data), sha256: sha(file.data)});
const grantOf = grant => ({id: grant?.id ?? null, dedup: grant?.dedup ?? null, upload_url: grant?.upload_url ?? null, length: grant?.headers?.['content-length'] ?? null});

async function openedFile(ports, id) {
  const {status, body} = await ports.call('/v1/files/' + id, {as: 'reader'});
  return {http: status, code: body?.code ?? null, id: body?.id ?? null, filename: body?.filename ?? null, status: body?.status ?? null, sha256: body?.sha256 ?? null};
}

async function filled(ports, grant, file) {
  const upload = await ports.raw(grant.upload_url, {as: 'owner', method: 'PUT', bytes: file.data, headers: {'content-length': String(Buffer.byteLength(file.data))}});
  const finalized = await ports.call(`/v1/files/${grant.id}/finalize`, {as: 'owner', method: 'POST', body: {sha256: sha(file.data)}});
  return {upload: {http: upload.status, code: upload.code}, finalized: {...reply(finalized), status: finalized.body?.status ?? null}};
}

const batchOf = async (ports, files) => {
  const response = await ports.call('/v1/files/batch-create', {as: 'owner', method: 'POST', body: {files: files.map(entryOf)}});
  return {...reply(response), grants: (response.body?.files ?? []).map(grantOf)};
};

async function mixedBatch(ports) {
  // Unique bytes per run, a different length per position: only the established bytes can be deduplicated.
  const run = randomUUID();
  const file = (label, data) => ({filename: `QA14518 ${label} ${run.slice(0, 8)}.txt`, data: `${data} ${run}\n`});
  const established = file('established', 'Synthetic established batch content');
  const files = [
    file('first new', 'First new synthetic batch content, 12.50 €'),
    {...established, filename: `QA14518 known again ${run.slice(0, 8)}.txt`},
    file('second new', 'Second new batch content'),
  ];
  const seen = {established, files, setup: await batchOf(ports, [established])};
  const [origin] = seen.setup.grants;
  if (!origin?.id || !origin.upload_url) return seen;
  seen.setup.filled = await filled(ports, origin, established);
  seen.setup.before = await openedFile(ports, origin.id);
  seen.batch = await batchOf(ports, files);
  seen.positions = [];
  for (const [index, grant] of seen.batch.grants.slice(0, files.length).entries()) {
    const row = {index};
    seen.positions.push(row);
    if (!grant.id) continue;
    row.granted = await openedFile(ports, grant.id);
    if (grant.upload_url) row.filled = await filled(ports, grant, files[index]);
    row.after = await openedFile(ports, grant.id);
    const content = await ports.download(`/v1/files/${grant.id}/content`);
    row.content = {http: content.status, code: content.code, text: content.text};
  }
  return seen;
}

function verdictOfMixedBatch(seen) {
  const {established, files, setup, batch, positions} = seen;
  const [origin] = setup.grants;
  if (setup.http !== 201 || !setup.filled) return [answered('allocating the established file', setup)];
  if (setup.before.http !== 200 || setup.before.status !== 'ready' || setup.before.sha256 !== sha(established.data))
    return [`the established file is ${show(setup.before)} instead of ready with its uploaded SHA-256`];
  if (batch.http !== 201) return [answered('the mixed batch', batch)];
  if (batch.grants.length !== files.length) return [`the mixed batch returned ${batch.grants.length} entries for ${files.length} positions`];
  const problems = [];
  const fresh = [0, 2];
  const known = batch.grants[1];
  if (known.id !== origin.id || known.dedup !== true || known.upload_url !== '')
    problems.push(`position 1 (known bytes) returned ${show(known)} instead of the existing file ${origin.id} with dedup and no upload URL`);
  for (const index of fresh) {
    const grant = batch.grants[index];
    const size = String(Buffer.byteLength(files[index].data));
    if (!grant.id || grant.dedup !== false || !grant.upload_url) problems.push(`position ${index} (new bytes) returned ${show(grant)} instead of an upload grant`);
    if (grant.length !== size) problems.push(`position ${index} was granted content-length ${show(grant.length)} instead of ${show(size)}`);
  }
  for (const field of ['id', 'upload_url']) {
    const values = [origin[field], ...fresh.map(index => batch.grants[index][field])];
    if (new Set(values).size !== values.length) problems.push(`the new positions do not have separate grants: ${field} ${show(values)}`);
  }
  for (const {index, granted, filled: stored, after, content} of positions) {
    if (!granted) continue;
    const isKnown = index === 1;
    const file = isKnown ? established : files[index];
    // The reader identifies each slot's file by the name and state its input position asked for.
    const state = isKnown ? 'ready' : 'pending';
    if (granted.http !== 200) problems.push(answered(`position ${index}: the reader's GET /v1/files/${batch.grants[index].id}`, granted));
    else if (granted.filename !== file.filename || granted.status !== state)
      problems.push(`position ${index}: the reader saw ${show(granted.filename)} as ${show(granted.status)} instead of ${show(file.filename)} as ${show(state)}`);
    if (!isKnown && stored && (stored.upload.http !== 200 || stored.finalized.http !== 200))
      problems.push(`position ${index}: ${answered('uploading', stored.upload)} and ${answered('finalizing', stored.finalized)}`);
    if (after.http !== 200 || after.status !== 'ready' || after.sha256 !== sha(file.data))
      problems.push(`position ${index}: the reader saw ${show(after.status)} with SHA-256 ${after.sha256} instead of "ready" with ${sha(file.data)}`);
    if (content.http !== 200) problems.push(answered(`position ${index}: the reader's download`, content));
    else if (content.text !== file.data) problems.push(`position ${index}: the reader downloaded ${show(content.text)} instead of ${show(file.data)}`);
  }
  return problems;
}

const steps = [decimalCent, halfEven, asyncReconnect, mixedBatch];
const verdicts = [verdictOfDecimalCent, verdictOfHalfEven, verdictOfAsyncReconnect, verdictOfMixedBatch];

export async function exercise(index, ports) {
  return steps[index](ports);
}

export function judge(index, observation) {
  const problems = verdicts[index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
