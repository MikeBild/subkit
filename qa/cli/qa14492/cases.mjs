// QA-14492 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args)                                the signed CLI as the workspace owner, through the recording
//                                                  proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as | key, method, body})   HTTP as "owner" or as the separately invited "reader";
//                                                  throws on a non-2xx answer
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.poller()                                 a persistent keep-alive HTTP client on the Engine:
//                                                  {read(key, label) -> {status, socket, reused}, close()}
//   ports.engines(labels)                          isolated simulated HTTP engines on loopback:
//                                                  {urls: {label: url}, received: [{engine, method, path}], close()}
//   ports.isolatedCli(home, args)                  the signed CLI with only a temporary HOME (no Engine or key
//                                                  in its environment): {exit, stdout, stderr}
//   ports.home()                                   a new empty temporary HOME for isolatedCli
//   ports.receiver                                 the loopback dispatch receiver: {url, received: [...]}
//   ports.file(name, content)                      writes a fixture file into the case folder, answers its path
//   ports.digest(content)                          SHA-256 hex of a string or buffer
//   ports.secret(value)                            withholds a one-time value from every receipt
//   ports.execution(id)                            claims an execution started inside the case
export const ids = [
  'cli-revoke-one-key-during-continuous-calls',
  'cli-route-one-read-to-another-engine',
  'cli-run-saved-workflow-with-local-document-input',
];
export const expected = [
  'Revocation stops the next requests from an already connected polling client while a sibling credential retains access.',
  'A single health read reaches the explicitly selected engine. The next unqualified read reaches the original active engine.',
  'A CLI local document becomes the workflow multipart part while the separately supplied marker survives.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr, calls }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400), ...(calls ? { calls } : {}) });

// ---- 1. Revoke one key while a connected client keeps polling ----

const POLL = '/v1/workflows?limit=1';

async function revokeDuringPolling(ports) {
  const issue = async name => {
    const run = await ports.cli(['apikeys', 'create', '--name', name, '--scopes', 'workflow:read']);
    const body = parse(run.stdout);
    const plaintext = typeof body?.plaintext_key === 'string' ? body.plaintext_key : null;
    if (plaintext) ports.secret(plaintext);
    return { ...cliRow(run), id: body?.id ?? null, plaintext };
  };
  const target = await issue('qa14492-retiring-poller');
  const sibling = await issue('qa14492-surviving-poller');
  const issued = { target: { exit: target.exit, id: target.id, stderr: target.stderr },
    sibling: { exit: sibling.exit, id: sibling.id, stderr: sibling.stderr } };
  if (!target.plaintext || !sibling.plaintext) return { issued };
  // One persistent connection per caller: the target's requests after the revoke reuse its open socket.
  const targetClient = ports.poller();
  const siblingClient = ports.poller();
  try {
    const before = [await targetClient.read(target.plaintext, 'target before'), await targetClient.read(target.plaintext, 'target repeat')];
    const siblingBefore = await siblingClient.read(sibling.plaintext, 'sibling before');
    const revoke = cliRow(await ports.cli(['apikeys', 'revoke', target.id]));
    const after = [await targetClient.read(target.plaintext, 'target after'), await targetClient.read(target.plaintext, 'target repeat after')];
    const siblingAfter = await siblingClient.read(sibling.plaintext, 'sibling after');
    // Independent channel: the separately invited administrator reads the key inventory.
    const inventory = (await ports.request('/v1/identity/api-keys', { as: 'reader' })).items ?? [];
    const record = id => {
      const row = inventory.find(item => item.id === id);
      return row ? { present: true, revoked_at: row.revoked_at ?? null } : { present: false, revoked_at: null };
    };
    return { issued, before, siblingBefore, revoke, after, siblingAfter,
      inventory: { target: record(target.id), sibling: record(sibling.id) } };
  } finally {
    targetClient.close();
    siblingClient.close();
  }
}

function verdictOfRevoke(seen) {
  const { issued } = seen;
  for (const [label, key] of Object.entries(issued))
    if (key.exit !== 0 || !key.id) return [`apikeys create for the ${label} key failed (exit ${key.exit}: ${key.stderr})`];
  if (!seen.before) return ['apikeys create did not show the one-time key values'];
  const problems = [];
  const statuses = rows => rows.map(row => row.status);
  if (statuses(seen.before).join() !== '200,200') return [`the target key polled ${statuses(seen.before)} before the revoke, not 200,200`];
  if (seen.siblingBefore.status !== 200) return [`the sibling key polled ${seen.siblingBefore.status} before the revoke, not 200`];
  if (seen.revoke.exit !== 0) return [`apikeys revoke failed (exit ${seen.revoke.exit}: ${seen.revoke.stderr})`];
  const socket = seen.before[1].socket;
  const retained = seen.after.every(row => row.reused && row.socket === socket);
  if (!retained) problems.push(`the requests after the revoke did not use the connection that polled before it (sockets ${seen.before.map(row => row.socket)} then ${seen.after.map(row => row.socket + (row.reused ? ' reused' : ' new'))})`);
  if (statuses(seen.after).join() !== '401,401')
    problems.push(`the already connected client still polled ${statuses(seen.after)} with the revoked key instead of 401,401`);
  if (seen.siblingAfter.status !== 200) problems.push(`the sibling key polled ${seen.siblingAfter.status} after the revoke, not 200`);
  if (seen.inventory.target.present && !seen.inventory.target.revoked_at)
    problems.push('the reader\'s key inventory still lists the target key as active');
  if (!seen.inventory.sibling.present || seen.inventory.sibling.revoked_at)
    problems.push(`the reader's key inventory shows the sibling key as ${seen.inventory.sibling.present ? 'revoked' : 'missing'}`);
  return problems;
}

// ---- 2. Route one health read to another engine ----

async function routeOneRead(ports) {
  const fixture = await ports.engines(['primary', 'secondary']);
  try {
    const home = ports.home();
    const run = async args => {
      const offset = fixture.received.length;
      const result = await ports.isolatedCli(home, args);
      const health = parse(result.stdout)?.health ?? null;
      return { args, ...cliRow(result), healthStatus: health?.status ?? null,
        received: fixture.received.slice(offset).map(row => row.engine) };
    };
    // Setup through the CLI itself: two saved engines, primary active.
    const setup = [];
    for (const name of ['primary', 'secondary'])
      setup.push(await run(['profile', 'add', '--name', name, '--engine-url', fixture.urls[name], '--api-key', 'synthetic-' + name]));
    setup.push(await run(['profile', 'use', 'primary']));
    const control = await run(['health', '--json']);
    const selected = await run(['health', '--json', '--profile', 'secondary']);
    const unqualified = await run(['health', '--json']);
    return { setup: setup.map(({ args, exit, stderr }) => ({ args, exit, stderr })), control, selected, unqualified };
  } finally {
    await fixture.close();
  }
}

function verdictOfRoute(seen) {
  const failedSetup = seen.setup.find(row => row.exit !== 0);
  if (failedSetup) return [`profile setup "${failedSetup.args.join(' ')}" failed (exit ${failedSetup.exit}: ${failedSetup.stderr})`];
  const reached = row => [...new Set(row.received)].sort().join(',') || 'no engine';
  const healthy = (row, engine) => row.exit === 0 && row.received.length > 0 && reached(row) === engine && row.healthStatus === 'ok';
  if (!healthy(seen.control, 'primary'))
    return [`the control read without --profile reached ${reached(seen.control)} (exit ${seen.control.exit}, health ${seen.control.healthStatus}) instead of only primary`];
  const problems = [];
  if (!healthy(seen.selected, 'secondary'))
    problems.push(`health --profile secondary reached ${reached(seen.selected)} (exit ${seen.selected.exit}, health ${seen.selected.healthStatus}) instead of only secondary`);
  if (!healthy(seen.unqualified, 'primary'))
    problems.push(`the next unqualified health read reached ${reached(seen.unqualified)} (exit ${seen.unqualified.exit}, health ${seen.unqualified.healthStatus}) instead of only primary`);
  return problems;
}

// ---- 3. Run a saved workflow with a local document input ----

// Binary on purpose: NUL and 0xFF bytes survive only a byte-exact multipart part.
export const DOCUMENT = Buffer.from([0x00, 0x51, 0x41, 0x14, 0x49, 0x32, 0x0a, 0xff, 0xfe, 0x00, 0x2d, 0x34, 0x33]);
export const MARKER = 'route-43';

async function documentInput(ports) {
  const connector = await ports.request('/v1/connectors', { as: 'owner', method: 'POST', body: {
    name: 'QA14492 dispatch receiver', slug: 'qa14492-dispatch-receiver', driver: 'http', environment: 'dev',
    base_url: ports.receiver.url, auth_type: 'none',
  } });
  const created = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: {
    name: 'QA14492 deliver named document', slug: 'qa14492-deliver-named-document',
    input_schema: { type: 'object', required: ['document', 'marker'],
      properties: { document: { type: 'object' }, marker: { type: 'string' } } },
    steps: [{ id: 'deliver', kind: 'request', connector_id: connector.id, method: 'POST', path: '/intake',
      boundary: { variables: {}, max_body_bytes: 4096, max_calls: 1 },
      multipart: [{ name: 'document', file: '${input.document}' }, { name: 'marker', value: '${input.marker}' }] }],
  } });
  const workflowPath = '/v1/workflows/' + created.id;
  // An approval is a human act: it goes through the owner's Cockpit session.
  const preview = await ports.request(workflowPath + '/versions/' + created.current_version_id + '/authority-preview?environment=dev', { as: 'owner' });
  await ports.session(workflowPath + '/execution-authorities', { method: 'POST', body: {
    workflow_version_id: created.current_version_id, execution_environment: 'dev', expected_manifest_digest: preview.digest,
    valid_from: preview.suggested_bounds?.valid_from, valid_until: preview.suggested_bounds?.valid_until, max_runs: 4,
  } });
  const path = ports.file('dispatch/delivery-note.bin', DOCUMENT);
  const before = ports.receiver.received.length;
  const run = await ports.cli(['workflows', 'run', created.id, '--input', JSON.stringify({ marker: MARKER }),
    '--input-file', 'document=' + path]);
  const started = parse(run.stdout);
  const executionId = typeof started?.execution_id === 'string' ? started.execution_id : null;
  if (executionId) ports.execution(executionId);
  const received = ports.receiver.received.slice(before);
  // Independent channel: the separately invited administrator reads the execution.
  const execution = executionId ? await ports.request('/v1/executions/' + executionId, { as: 'reader' }) : null;
  return {
    local: { size: DOCUMENT.length, sha256: ports.digest(DOCUMENT) },
    run: { ...cliRow(run), executionId, uploads: run.calls.filter(call => /^\/v1\/files/.test(call.path)).length },
    execution: execution && { status: execution.status, workflow_id: execution.workflow_id ?? null,
      marker: execution.input?.marker ?? null, document: execution.input?.document ?? null },
    workflow: created.id,
    received,
  };
}

function verdictOfDocument(seen) {
  const { run, execution, local } = seen;
  if (run.exit !== 0 || !run.executionId) return [`workflows run with --input-file failed (exit ${run.exit}: ${run.stderr})`];
  const problems = [];
  if (!execution) return ['the reader could not open the execution'];
  if (execution.status !== 'succeeded') problems.push(`the execution reads as ${execution.status}, not succeeded`);
  if (execution.workflow_id && execution.workflow_id !== seen.workflow) problems.push(`the execution ran workflow ${execution.workflow_id}, not ${seen.workflow}`);
  if (execution.marker !== MARKER) problems.push(`the execution input keeps marker ${JSON.stringify(execution.marker)} instead of ${MARKER}`);
  if (!execution.document || typeof execution.document !== 'object') problems.push(`the execution input holds document ${JSON.stringify(execution.document)} instead of a file reference`);
  if (seen.received.length !== 1) return [...problems, `the receiver got ${seen.received.length} dispatches instead of one`];
  const [part] = seen.received;
  if (!part.multipart) return [...problems, `the receiver got ${part.contentType ?? 'no content type'} instead of a multipart body`];
  if (part.document?.sha256 !== local.sha256 || part.document?.size !== local.size)
    problems.push(`the multipart part "document" holds ${JSON.stringify(part.document)} instead of the local file (${local.size} bytes, SHA-256 ${local.sha256})`);
  if (part.marker !== MARKER) problems.push(`the multipart part "marker" holds ${JSON.stringify(part.marker)} instead of ${MARKER}`);
  return problems;
}

export async function exercise(index, ports) {
  return [revokeDuringPolling, routeOneRead, documentInput][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfRevoke, verdictOfRoute, verdictOfDocument][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
