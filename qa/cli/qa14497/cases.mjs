// QA-14497 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as, cut})                     the signed CLI as "owner" (an administrator, default) or as the
//                                                  invited "member", through the recording proxy; `cut: {path, after}`
//                                                  delivers only the first `after` bytes of that response body and
//                                                  then drops the connection: {exit, stdout, stderr,
//                                                  calls: [{method, path, status, cut?: {sent, total}}]}
//   ports.request(path, {as, method, body})        HTTP as "owner" or the separately invited administrator "reader";
//                                                  throws on a non-2xx answer
//   ports.probe(path, {as})                        HTTP GET that never throws: {status, body}
//   ports.content(path, {as})                      HTTP GET of bytes: {status, size, sha256}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.receiver                                 the loopback dispatch receiver: {url, received: [{sha256, size}]};
//                                                  it answers with the generated CSV `GENERATED`
//   ports.file(name, content)                      writes a fixture file into the case folder, answers its path
//   ports.path(name)                               the absolute path of `name` in the case folder (folder created)
//   ports.read(path)                               the bytes of a local file or null
//   ports.list(path)                               the entry names of a local folder
//   ports.digest(content)                          SHA-256 hex of a string or buffer
//   ports.uuid()                                   a fresh random UUID
//   ports.execution(id)                            claims an execution started inside the case
export const ids = [
  'cli-reserve-fixed-workflow-id-for-admin',
  'cli-result-download-list-distinguishes-uploaded-input',
  'cli-retain-last-complete-local-copy-during-interrupted-download',
];
export const expected = [
  'A member can create an ordinary workflow but receives 403 forbidden for a chosen ID. The rejected ID and slug remain unused. An administrator can then create exactly that ID.',
  'Through the CLI, the generated workflow result file can be distinguished from the uploaded input attachment',
  'Preserve the last complete local export when refreshing it over an interrupted connection',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const lastCall = (calls, method, path) => [...(calls ?? [])].reverse().find(call => call.method === method && call.path === path) ?? null;
const fingerprint = (ports, bytes) => bytes ? { size: bytes.length, sha256: ports.digest(bytes) } : null;
const same = (a, b) => Boolean(a && b && a.size === b.size && a.sha256 === b.sha256);

// ---- 1. Reserve a fixed workflow ID for administrators ----

export const FIXED_SLUG = 'qa14497-fixed-onboarding-workflow';
export const ORDINARY_SLUG = 'qa14497-ordinary-member-workflow';
const definition = slug => ({ name: slug, slug, steps: [{ id: 'marker', kind: 'transform', language: 'javascript',
  expression: 'return { marker: ' + JSON.stringify(slug) + ' };' }] });

async function reserveFixedId(ports) {
  const fixed = ports.uuid();
  const fixedFile = ports.file('fixed-workflow.json', JSON.stringify({ ...definition(FIXED_SLUG), id: fixed }));
  const ordinaryFile = ports.file('ordinary-workflow.json', JSON.stringify(definition(ORDINARY_SLUG)));
  const create = async (file, as) => {
    const run = await ports.cli(['workflows', 'create', '--file', file, '--skip-checks', '--json'], { as });
    const body = parse(run.stdout);
    const code = body?.code ?? body?.error?.code ?? parse(run.stderr)?.code ?? (/\bforbidden\b/i.test(run.stderr + run.stdout) ? 'forbidden' : null);
    return { ...cliRow(run), status: lastCall(run.calls, 'POST', '/v1/workflows')?.status ?? null,
      id: run.exit === 0 && typeof body?.id === 'string' ? body.id : null, code };
  };
  // Independent channel: the separately invited administrator reads the ID and the slug.
  const readWorkflow = async id => {
    const { status, body } = await ports.probe('/v1/workflows/' + id, { as: 'reader' });
    return { status, id: body?.id ?? null, slug: body?.slug ?? null };
  };
  const slugUses = async slug => ((await ports.request('/v1/workflows?q=' + slug + '&limit=100', { as: 'reader' })).items ?? [])
    .filter(row => row.slug === slug).map(row => row.id);
  const refused = await create(fixedFile, 'member');
  const afterRefusal = { byId: await readWorkflow(fixed), slugIds: await slugUses(FIXED_SLUG) };
  const ordinary = await create(ordinaryFile, 'member');
  const ordinaryReadback = ordinary.id ? await readWorkflow(ordinary.id) : null;
  const admin = await create(fixedFile, 'owner');
  const fixedReadback = await readWorkflow(fixed);
  return { fixed, refused, afterRefusal, ordinary, ordinaryReadback, admin, fixedReadback };
}

function verdictOfFixedId(seen) {
  const problems = [];
  const { refused, afterRefusal, ordinary, ordinaryReadback, admin, fixedReadback, fixed } = seen;
  if (refused.status !== 403) problems.push(`the member's workflows create with the chosen ID ${fixed} answered HTTP ${refused.status} instead of 403`);
  else if (refused.code !== 'forbidden') problems.push(`the member's refusal carried code ${JSON.stringify(refused.code)} instead of forbidden`);
  if (refused.exit === 0) problems.push('the member\'s workflows create with a chosen ID exited 0');
  if (afterRefusal.byId.status !== 404) problems.push(`after the refusal the reader read the chosen ID with HTTP ${afterRefusal.byId.status} instead of 404`);
  if (afterRefusal.slugIds.length) problems.push(`after the refusal the slug ${FIXED_SLUG} was already used by ${afterRefusal.slugIds.join(', ')}`);
  if (ordinary.exit !== 0 || ordinary.status !== 201 || !ordinary.id)
    problems.push(`the member's ordinary workflows create answered HTTP ${ordinary.status} (exit ${ordinary.exit}: ${ordinary.stderr})`);
  else {
    if (ordinary.id === fixed) problems.push('the member\'s ordinary workflow took the chosen ID');
    if (ordinaryReadback?.status !== 200 || ordinaryReadback.slug !== ORDINARY_SLUG)
      problems.push(`the reader read the member's ordinary workflow as HTTP ${ordinaryReadback?.status} with slug ${JSON.stringify(ordinaryReadback?.slug)}`);
  }
  if (admin.exit !== 0 || admin.status !== 201)
    problems.push(`the administrator's workflows create with the chosen ID answered HTTP ${admin.status} (exit ${admin.exit}: ${admin.stderr})`);
  else if (admin.id !== fixed) problems.push(`the administrator's create answered ID ${admin.id} instead of the chosen ${fixed}`);
  if (fixedReadback.status !== 200 || fixedReadback.id !== fixed || fixedReadback.slug !== FIXED_SLUG)
    problems.push(`the reader read the chosen ID as HTTP ${fixedReadback.status} with ID ${fixedReadback.id} and slug ${JSON.stringify(fixedReadback.slug)} instead of ${fixed} / ${FIXED_SLUG}`);
  return problems;
}

// ---- 2. Tell the generated result file apart from the uploaded input ----

export const INPUT = Buffer.from('Dispatch attachment supplied by the operator\nROUTE-14497,pending\n');
export const GENERATED = Buffer.from('dispatch,status\nROUTE-14497,accepted\n');
const FILE_ID = /fid_[0-9a-f-]{36}/;

export function outputFiles(stdout) {
  const section = String(stdout ?? '').split('Output files:')[1];
  if (section === undefined) return [];
  return section.split('\n').map(line => line.trim().match(FILE_ID)?.[0]).filter(Boolean);
}

async function resultVersusInput(ports) {
  const connector = await ports.request('/v1/connectors', { as: 'owner', method: 'POST', body: {
    name: 'QA14497 artifact receiver', slug: 'qa14497-artifact-receiver', driver: 'http', environment: 'dev',
    base_url: ports.receiver.url, auth_type: 'none',
  } });
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: {
    name: 'QA14497 generate dispatch receipt', slug: 'qa14497-generate-dispatch-receipt',
    input_schema: { type: 'object', required: ['attachment'], properties: { attachment: { type: 'object' } } },
    steps: [{ id: 'receipt', kind: 'request', connector_id: connector.id, method: 'POST', path: '/artifact',
      boundary: { variables: {}, max_body_bytes: 4096, max_calls: 1 },
      multipart: [{ name: 'attachment', file: '${input.attachment}' }] }],
  } });
  const workflowPath = '/v1/workflows/' + created.id;
  // An approval is a human act: it goes through the owner's Cockpit session.
  const preview = await ports.request(workflowPath + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
  await ports.session(workflowPath + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs: 4,
  } });
  const uploadRun = await ports.cli(['files', 'upload', ports.file('input/dispatch-attachment.txt', INPUT), '--json']);
  const inputId = parse(uploadRun.stdout)?.id ?? null;
  const upload = { ...cliRow(uploadRun), id: inputId };
  if (!inputId) return { upload };
  const before = ports.receiver.received.length;
  const runRun = await ports.cli(['workflows', 'run', created.id, '--input', JSON.stringify({ attachment: { $file: inputId } })]);
  const executionId = parse(runRun.stdout)?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  const run = { ...cliRow(runRun), executionId };
  const received = ports.receiver.received.slice(before);
  if (!executionId) return { upload, run, received };
  // The member retrieves the result through the CLI only.
  const getRun = await ports.cli(['executions', 'get', executionId], { as: 'member' });
  const listed = outputFiles(getRun.stdout);
  const get = { ...cliRow(getRun), listed };
  const candidates = listed.filter(id => id !== inputId);
  let download = null;
  if (candidates.length === 1) {
    const destination = ports.path('member/retrieved-result.csv');
    const downloadRun = await ports.cli(['files', 'download', candidates[0], '--output', destination], { as: 'member' });
    download = { ...cliRow(downloadRun), id: candidates[0], disk: fingerprint(ports, ports.read(destination)) };
  }
  // Independent channel: the separately invited administrator reads the execution and every listed file.
  const execution = await ports.request('/v1/executions/' + executionId, { as: 'reader' });
  const contents = {};
  for (const id of new Set([...listed, inputId])) contents[id] = await ports.content('/v1/files/' + id + '/content', { as: 'reader' });
  return { upload, run, received, get, download,
    execution: { status: execution.status ?? null, referencesInput: JSON.stringify(execution.input ?? null).includes(inputId) },
    contents, input: fingerprint(ports, INPUT), generated: fingerprint(ports, GENERATED) };
}

function verdictOfResult(seen) {
  const { upload, run, received, get, download, execution, contents, input, generated } = seen;
  if (upload.exit !== 0 || !upload.id) return [`files upload of the input attachment failed (exit ${upload.exit}: ${upload.stderr})`];
  if (run.exit !== 0 || !run.executionId) return [`workflows run failed (exit ${run.exit}: ${run.stderr})`];
  const problems = [];
  if (execution.status !== 'succeeded') problems.push(`the reader reads the execution as ${execution.status}, not succeeded`);
  if (!execution.referencesInput) problems.push(`the execution input does not reference the uploaded attachment ${upload.id}`);
  if (received.length !== 1 || received[0].sha256 !== input.sha256)
    problems.push(`the receiver got ${received.length} dispatches${received.length ? ' with ' + received.map(row => row.sha256.slice(0, 12)).join(', ') : ''} instead of one carrying the uploaded attachment`);
  if (get.exit !== 0) return [...problems, `executions get failed for the member (exit ${get.exit}: ${get.stderr})`];
  if (get.listed.includes(upload.id)) problems.push(`executions get lists the uploaded input ${upload.id} among the Output files (${get.listed.join(', ')})`);
  const results = get.listed.filter(id => id !== upload.id);
  if (results.length !== 1) return [...problems, `executions get lists ${results.length} generated files (${get.listed.join(', ') || 'no Output files section'}) instead of the one generated receipt`];
  if (!same(contents[results[0]], generated)) problems.push(`the reader reads the listed file ${results[0]} as ${JSON.stringify(contents[results[0]])} instead of the generated receipt (${generated.size} bytes)`);
  if (!same(contents[upload.id], input)) problems.push(`the reader reads the uploaded input as ${JSON.stringify(contents[upload.id])} instead of the attachment`);
  if (download.exit !== 0) problems.push(`files download of the listed result failed for the member (exit ${download.exit}: ${download.stderr})`);
  else if (!same(download.disk, generated)) problems.push(`files download wrote ${JSON.stringify(download.disk)} instead of the generated receipt (${generated.size} bytes)`);
  return problems;
}

// ---- 3. Keep the last complete local export during an interrupted refresh ----

export const PREVIOUS = Buffer.from('Approved export QA14497, version 1\naccount,balance\nA-1,100\n');
export const REFRESHED = Buffer.alloc(512 * 1024, 'Approved export QA14497, version 2, refreshed line\n');
export const CUT_AFTER = 64 * 1024;

async function interruptedRefresh(ports) {
  const uploadRun = await ports.cli(['files', 'upload', ports.file('source/v1/approved-export.txt', PREVIOUS), '--json']);
  const fileId = parse(uploadRun.stdout)?.id ?? null;
  const upload = { ...cliRow(uploadRun), id: fileId };
  if (!fileId) return { upload };
  const local = ports.path('local/approved-export.txt');
  const download = async cut => {
    const run = await ports.cli(['files', 'download', fileId, '--output', local], cut ? { cut } : {});
    const content = lastCall(run.calls, 'GET', '/v1/files/' + fileId + '/content');
    return { ...cliRow(run), content: content && { status: content.status, ...(content.cut ? { cut: content.cut } : {}) },
      disk: fingerprint(ports, ports.read(local)), folder: ports.list(ports.path('local')) };
  };
  const initial = await download();
  const replace = cliRow(await ports.cli(['files', 'replace', fileId, ports.file('source/v2/approved-export.txt', REFRESHED), '--json']));
  const interrupted = await download({ path: '/v1/files/' + fileId + '/content', after: CUT_AFTER });
  const retry = await download();
  // Independent channel: the separately invited administrator reads the current content.
  const current = await ports.content('/v1/files/' + fileId + '/content', { as: 'reader' });
  return { upload, initial, replace, interrupted, retry, current,
    previous: fingerprint(ports, PREVIOUS), refreshed: fingerprint(ports, REFRESHED) };
}

function verdictOfRefresh(seen) {
  const { upload, initial, replace, interrupted, retry, current, previous, refreshed } = seen;
  if (upload.exit !== 0 || !upload.id) return [`files upload of the approved export failed (exit ${upload.exit}: ${upload.stderr})`];
  if (initial.exit !== 0 || !same(initial.disk, previous)) return [`the first files download did not write the approved export (exit ${initial.exit}, disk ${JSON.stringify(initial.disk)}: ${initial.stderr})`];
  if (replace.exit !== 0) return [`files replace failed (exit ${replace.exit}: ${replace.stderr})`];
  if (!interrupted.content?.cut || interrupted.content.cut.sent >= interrupted.content.cut.total)
    return [`the refresh was not interrupted (content request ${JSON.stringify(interrupted.content)})`];
  const problems = [];
  if (interrupted.exit === 0) problems.push(`files download over the interrupted connection exited 0 after ${interrupted.content.cut.sent} of ${interrupted.content.cut.total} bytes`);
  if (!same(interrupted.disk, previous))
    problems.push(`after the interrupted refresh the local export holds ${JSON.stringify(interrupted.disk)} instead of the last complete copy (${previous.size} bytes, SHA-256 ${previous.sha256})`);
  if (!same(current, refreshed)) problems.push(`the reader reads the current export as ${JSON.stringify(current)} instead of the replacement`);
  if (retry.exit !== 0 || !same(retry.disk, refreshed))
    problems.push(`the healthy refresh wrote ${JSON.stringify(retry.disk)} (exit ${retry.exit}: ${retry.stderr}) instead of the replacement (${refreshed.size} bytes)`);
  return problems;
}

export async function exercise(index, ports) {
  return [reserveFixedId, resultVersusInput, interruptedRefresh][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfFixedId, verdictOfResult, verdictOfRefresh][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
