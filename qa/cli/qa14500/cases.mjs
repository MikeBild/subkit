// QA-14500 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {as})                          the signed CLI as "owner" (an administrator, default) or as the
//                                                  separately invited administrator "reader" with their own key, through
//                                                  the recording proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as, method, body, headers}) HTTP as "owner" or "reader"; throws on a non-2xx answer
//   ports.probe(path, {as})                        HTTP GET that never throws: {status, body}
//   ports.session(path, {method, body})            the owner's signed-in Cockpit session (human approvals)
//   ports.publicGet(path)                          anonymous GET: {status, contentType, bytes, sha256, text}
//   ports.verified                                 {tag, version, manifest, cliSha256}: the pinned release, the signed
//                                                  SHA256SUMS the Engine is configured with as its CLI bundle and the
//                                                  digest of the separately verified signed CLI
//   ports.base                                     the Engine's base URL
//   ports.file(name, value)                        writes a JSON file into the case folder and answers its path
//   ports.principals                               {owner, ownerKey, reader}: user and API-key IDs
//   ports.now()                                    the current instant as an ISO string
//   ports.execution(id)                            claims an execution started inside the case
export const ids = [
  'connector-cli-maintain-saved-metadata',
  'engine-installer-linux-pin-matches-signed-cli-version',
  'execution-draft-run-leaves-saved-workflow-inventory-untouched',
  'execution-history-preserves-original-start-channel',
];
export const expected = [
  'An independent read shows the requested changes and all other metadata unchanged.',
  'The Linux installer defaults to the serving release and offers the configured Engine bundle, matching the independently verified CLI version.',
  'A CLI draft completes and can be reopened as an execution, without adding its definition to the saved inventory.',
  'A workflow history retains the original CLI and API channels and separates their runs when filtered.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const sorted = values => [...values].sort();
const same = (left, right) => JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
const show = value => JSON.stringify(value);
const itemsOf = body => Array.isArray(body?.items) ? body.items : Array.isArray(body) ? body : [];

// A saved workflow with one deterministic transform step.
export const MARKER = 'qa14500 journey fixture';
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

// ---- 1. Maintain a connector's saved metadata through the CLI ----

// Private addresses: the server-mode egress policy refuses delivery to them, so no probe can reach a receiver.
export const TARGET_A = 'http://10.254.0.10:8081';
export const TARGET_B = 'http://10.254.0.11:8081';
export const CONNECTOR_NAME = 'Synthetic intake relay';
export const CONNECTOR_RENAMED = 'Synthetic dispatch relay';
export const CONNECTOR_SLUG = 'qa14500-intake-relay';
export const REFUSED_SLUG = 'qa14500-delivery-refused';
export const PATH_BEFORE = '/status';
export const PATH_AFTER = '/check';
export const CONNECTOR_DESCRIPTION = 'Synthetic connector for the metadata maintenance journey';
const probeConfig = path => ({ probe_endpoint: { method: 'GET', path, expected_status: [200, 299] } });
export const connectorDefinition = slug => ({
  name: CONNECTOR_NAME, slug, driver: 'http', base_url: TARGET_A, auth_type: 'none', environment: 'dev',
  description: CONNECTOR_DESCRIPTION, config: probeConfig(PATH_BEFORE),
});

// The metadata a reader compares: the three fields the administrator changes, and everything else that must stay.
export const connectorView = body => body && typeof body === 'object' ? {
  id: body.id ?? null,
  name: body.display_name ?? body.name ?? null,
  slug: body.slug ?? null,
  driver: body.driver ?? null,
  base_url: body.base_url ?? null,
  auth_type: body.auth_type ?? null,
  environment: body.environment ?? null,
  description: body.description ?? null,
  probe_method: body.config?.probe_endpoint?.method ?? null,
  probe_path: body.config?.probe_endpoint?.path ?? null,
  probe_expected_status: body.config?.probe_endpoint?.expected_status ?? null,
} : null;
const CHANGED = ['name', 'base_url', 'probe_path'];

async function connectorMetadata(ports) {
  const readerList = async () => {
    const { status, body } = await ports.probe('/v1/connectors', { as: 'reader' });
    return { status, slugs: itemsOf(body).map(row => row.slug) };
  };
  // Given: the egress policy allows no delivery. A checked create probes the private target first and saves nothing.
  const checked = await ports.cli(['connectors', 'create', '--file', ports.file('refused.json', connectorDefinition(REFUSED_SLUG)), '--json']);
  const refused = { ...cliRow(checked), list: await readerList() };
  // When: create without a delivery test, rename, change the target, change the check path.
  const createRun = await ports.cli(['connectors', 'create', '--file', ports.file('create.json', connectorDefinition(CONNECTOR_SLUG)), '--skip-checks', '--json']);
  const id = parse(createRun.stdout)?.id ?? null;
  const create = { ...cliRow(createRun), id };
  if (createRun.exit !== 0 || !id) return { refused, create };
  // Independent channel: the separately invited administrator reads the connector through the CLI with their own key.
  const read = async () => {
    const run = await ports.cli(['connectors', 'get', id], { as: 'reader' });
    return { ...cliRow(run), view: connectorView(parse(run.stdout)) };
  };
  const initial = await read();
  const rename = cliRow(await ports.cli(['connectors', 'patch', id, '--name', CONNECTOR_RENAMED, '--json']));
  const afterRename = await read();
  const retarget = cliRow(await ports.cli(['connectors', 'patch', id, '--file', ports.file('target.json', { base_url: TARGET_B }), '--json']));
  const afterTarget = await read();
  const repath = cliRow(await ports.cli(['connectors', 'patch', id, '--file', ports.file('check-path.json', { config: probeConfig(PATH_AFTER) }), '--json']));
  const final = await read();
  const overHttp = await ports.probe('/v1/connectors/' + id, { as: 'reader' });
  return { refused, create, initial, rename, afterRename, retarget, afterTarget, repath, final,
    http: { status: overHttp.status, view: connectorView(overHttp.body) } };
}

function unchangedExcept(label, before, after, changing) {
  return Object.keys(before).filter(key => !changing.includes(key) && show(before[key]) !== show(after[key]))
    .map(key => `${label} changed ${key} from ${show(before[key])} to ${show(after[key])}`);
}

function verdictOfConnectorMetadata(seen) {
  const { refused, create, initial, rename, afterRename, retarget, afterTarget, repath, final, http } = seen;
  const problems = [];
  if (refused.exit === 0) problems.push(`connectors create without --skip-checks exited 0 although the egress policy allows no delivery to ${TARGET_A}`);
  if (refused.list.status !== 200) problems.push(`the reader listed connectors as HTTP ${refused.list.status}`);
  else if (refused.list.slugs.includes(REFUSED_SLUG)) problems.push(`the refused checked create still saved connector ${REFUSED_SLUG}`);
  if (create.exit !== 0 || !create.id) return [...problems, `connectors create --skip-checks exited ${create.exit} without a connector ID: ${create.stderr}`];
  const reads = [['after create', initial], ['after the rename', afterRename], ['after the target change', afterTarget], ['after the check path change', final]];
  for (const [label, row] of reads) if (row.exit !== 0 || !row.view) problems.push(`the reader's connectors get ${label} exited ${row.exit}: ${row.stderr}`);
  for (const [label, row] of [['patch --name', rename], ['patch --file (target)', retarget], ['patch --file (check path)', repath]])
    if (row.exit !== 0) problems.push(`connectors ${label} exited ${row.exit}: ${row.stderr}`);
  if (problems.length) return problems;
  const created = { id: create.id, name: CONNECTOR_NAME, slug: CONNECTOR_SLUG, driver: 'http', base_url: TARGET_A, auth_type: 'none',
    environment: 'dev', description: CONNECTOR_DESCRIPTION, probe_method: 'GET', probe_path: PATH_BEFORE, probe_expected_status: [200, 299] };
  for (const [key, value] of Object.entries(created))
    if (show(initial.view[key]) !== show(value)) problems.push(`after create the reader read ${key} ${show(initial.view[key])} instead of ${show(value)}`);
  const want = (label, view, values) => {
    for (const [key, value] of Object.entries(values))
      if (view[key] !== value) problems.push(`${label} the reader read ${key} ${show(view[key])} instead of ${show(value)}`);
  };
  want('after the rename', afterRename.view, { name: CONNECTOR_RENAMED, base_url: TARGET_A, probe_path: PATH_BEFORE });
  want('after the target change', afterTarget.view, { name: CONNECTOR_RENAMED, base_url: TARGET_B, probe_path: PATH_BEFORE });
  want('after the check path change', final.view, { name: CONNECTOR_RENAMED, base_url: TARGET_B, probe_path: PATH_AFTER });
  problems.push(...unchangedExcept('the rename', initial.view, afterRename.view, ['name']));
  problems.push(...unchangedExcept('the target change', afterRename.view, afterTarget.view, ['base_url']));
  problems.push(...unchangedExcept('the check path change', afterTarget.view, final.view, ['probe_path']));
  if (http.status !== 200) problems.push(`the reader read the connector over HTTP as ${http.status}`);
  else if (show(http.view) !== show(final.view)) problems.push(`over HTTP the reader read ${show(http.view)} instead of the CLI read ${show(final.view)}`);
  return problems;
}

// ---- 2. The Linux installer pins the serving release and the configured bundle ----

export const installerDefault = (script, name) =>
  String(script ?? '').match(new RegExp('^' + name + '="\\$\\{' + name + ':-([^}]*)\\}"$', 'm'))?.[1] ?? null;
export const manifestEntry = (manifest, name) =>
  String(manifest ?? '').split('\n').map(line => line.trim().match(/^([0-9a-f]{64})\s+\*?(\S+)$/i)).find(match => match?.[2] === name)?.[1]?.toLowerCase() ?? null;

async function installerPin(ports) {
  const installer = await ports.publicGet('/install');
  const health = await ports.publicGet('/health');
  const manifest = await ports.publicGet('/install/SHA256SUMS');
  const binary = await ports.publicGet('/install/subkit-linux-x64');
  const version = await ports.cli(['--version']);
  return {
    base: ports.base, verified: { tag: ports.verified.tag, version: ports.verified.version, cliSha256: ports.verified.cliSha256,
      manifestEntry: manifestEntry(ports.verified.manifest, 'subkit-linux-x64') },
    installer: { status: installer.status, contentType: installer.contentType, sha256: installer.sha256,
      version: installerDefault(installer.text, 'SUBKIT_VERSION'), download: installerDefault(installer.text, 'SUBKIT_DOWNLOAD_URL') },
    serving: { status: health.status, version: parse(health.text)?.version ?? null },
    manifest: { status: manifest.status, same: manifest.text === ports.verified.manifest, sha256: manifest.sha256 },
    binary: { status: binary.status, bytes: binary.bytes, sha256: binary.sha256 },
    cli: { ...cliRow(version), version: String(version.stdout ?? '').trim() },
  };
}

function verdictOfInstallerPin(seen) {
  const { base, verified, installer, serving, manifest, binary, cli } = seen;
  const problems = [];
  if (installer.status !== 200) return [`GET /install answered HTTP ${installer.status}`];
  if (!/^text\/x-shellscript/.test(installer.contentType ?? '')) problems.push(`GET /install answered content type ${show(installer.contentType)} instead of text/x-shellscript`);
  if (serving.status !== 200 || !serving.version) problems.push(`GET /health answered HTTP ${serving.status} without a version`);
  else {
    if (serving.version !== verified.version) problems.push(`the Engine serves version ${show(serving.version)} instead of the pinned release ${show(verified.version)}`);
    if (installer.version !== serving.version) problems.push(`the installer defaults SUBKIT_VERSION to ${show(installer.version)} instead of the serving release ${show(serving.version)}`);
  }
  if (installer.download !== base + '/install') problems.push(`the installer defaults SUBKIT_DOWNLOAD_URL to ${show(installer.download)} instead of the configured Engine bundle ${show(base + '/install')}`);
  if (manifest.status !== 200) problems.push(`GET /install/SHA256SUMS answered HTTP ${manifest.status}`);
  else if (!manifest.same) problems.push('GET /install/SHA256SUMS differs from the signed manifest the Engine is configured with');
  if (binary.status !== 200) problems.push(`GET /install/subkit-linux-x64 answered HTTP ${binary.status}`);
  else if (binary.sha256 !== verified.cliSha256 || binary.sha256 !== verified.manifestEntry)
    problems.push(`the bundled Linux CLI has digest ${binary.sha256} instead of the verified CLI ${verified.cliSha256} (signed manifest ${verified.manifestEntry})`);
  if (cli.exit !== 0) problems.push(`the verified CLI's --version exited ${cli.exit}: ${cli.stderr}`);
  else if (!cli.version.split(/\s+/).includes(installer.version ?? ''))
    problems.push(`the verified CLI reports version ${show(cli.version)}, the installer pins ${show(installer.version)}`);
  return problems;
}

// ---- 3. A CLI draft run leaves the saved inventory untouched ----

export const DRAFT_NAME = 'Synthetic unsaved draft board';
export const DRAFT_SLUG = 'qa14500-unsaved-draft';
export const DRAFT_LABEL = 'qa14500 draft label';
export const INVENTORY_SLUG = 'qa14500-saved-inventory-entry';

async function draftRun(ports) {
  const saved = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition('Synthetic saved inventory entry', INVENTORY_SLUG) });
  // Independent channel: the separately invited administrator reads the saved inventory over HTTP.
  const inventory = async () => {
    const all = await ports.probe('/v1/workflows?limit=100', { as: 'reader' });
    const byName = await ports.probe('/v1/workflows?' + new URLSearchParams({ q: DRAFT_NAME, limit: '100' }), { as: 'reader' });
    const bySlug = await ports.probe('/v1/workflows?' + new URLSearchParams({ q: DRAFT_SLUG, limit: '100' }), { as: 'reader' });
    return { status: [all.status, byName.status, bySlug.status], ids: sorted(itemsOf(all.body).map(row => row.id)),
      byName: itemsOf(byName.body).map(row => row.id), bySlug: itemsOf(bySlug.body).map(row => row.id) };
  };
  const before = await inventory();
  const started = await ports.cli(['workflows', 'run', '--draft', ports.file('draft.json', definition(DRAFT_NAME, DRAFT_SLUG)), '--name', DRAFT_LABEL, '--environment', 'dev']);
  const answer = parse(started.stdout);
  const executionId = answer?.execution_id ?? null;
  if (executionId) ports.execution(executionId);
  const run = { ...cliRow(started), executionId, status: answer?.status ?? null, output: answer?.output ?? null };
  if (started.exit !== 0 || !executionId) return { saved: saved.id, before, run };
  const detail = await ports.probe('/v1/executions/' + executionId, { as: 'reader' });
  const reopenedCli = await ports.cli(['executions', 'get', executionId, '--json']);
  const cliBody = parse(reopenedCli.stdout);
  const after = await inventory();
  return { saved: saved.id, before, run,
    reopened: {
      http: { status: detail.status, id: detail.body?.id ?? null, status_value: detail.body?.status ?? null,
        workflow_id: detail.body?.workflow_id ?? null, request_source: detail.body?.request_source ?? null },
      cli: { ...cliRow(reopenedCli), id: cliBody?.id ?? null, status_value: cliBody?.status ?? null, workflow_id: cliBody?.workflow_id ?? null },
    },
    after };
}

function verdictOfDraftRun(seen) {
  const { saved, before, run, reopened, after } = seen;
  const problems = [];
  if (before.status.some(status => status !== 200)) problems.push(`the reader read the inventory before the draft as HTTP ${show(before.status)}`);
  else if (!before.ids.includes(saved) || before.byName.length || before.bySlug.length)
    problems.push(`before the draft the inventory read ${show(before)} instead of the saved entry ${saved} and nothing named like the draft`);
  if (run.exit !== 0 || !run.executionId) return [...problems, `workflows run --draft exited ${run.exit} without an execution ID: ${run.stderr}`];
  if (run.status !== 'succeeded') problems.push(`workflows run --draft answered status ${show(run.status)} instead of succeeded`);
  if (run.output?.marker !== MARKER) problems.push(`workflows run --draft answered output ${show(run.output)} instead of the draft's marker`);
  const { http, cli } = reopened;
  if (http.status !== 200 || http.id !== run.executionId) problems.push(`the reader reopened execution ${run.executionId} as HTTP ${http.status} with ID ${show(http.id)}`);
  else {
    if (http.status_value !== 'succeeded') problems.push(`the reader reopened the draft execution with status ${show(http.status_value)} instead of succeeded`);
    if (http.workflow_id !== null) problems.push(`the reopened draft execution belongs to saved workflow ${show(http.workflow_id)}`);
    if (http.request_source !== 'cli') problems.push(`the reopened draft execution records request source ${show(http.request_source)} instead of cli`);
  }
  if (cli.exit !== 0) problems.push(`executions get ${run.executionId} --json exited ${cli.exit}: ${cli.stderr}`);
  else if (cli.id !== run.executionId || cli.status_value !== 'succeeded' || cli.workflow_id !== null)
    problems.push(`executions get ${run.executionId} --json showed ID ${show(cli.id)}, status ${show(cli.status_value)} and workflow ${show(cli.workflow_id)} instead of the succeeded draft without a saved workflow`);
  if (after.status.some(status => status !== 200)) problems.push(`the reader read the inventory after the draft as HTTP ${show(after.status)}`);
  else {
    if (!same(after.ids, before.ids)) problems.push(`the saved inventory changed from ${show(before.ids)} to ${show(after.ids)} after the draft run`);
    if (after.byName.length || after.bySlug.length) problems.push(`after the draft run the inventory finds ${show([...after.byName, ...after.bySlug])} by the draft's name or slug`);
  }
  return problems;
}

// ---- 4. The run history keeps the original start channel ----

export const CHANNEL_SLUG = 'qa14500-channel-subject';
export const CHANNEL_NEIGHBOUR_SLUG = 'qa14500-channel-neighbour';

async function startChannels(ports) {
  const subject = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition('Synthetic channel subject', CHANNEL_SLUG) });
  const neighbour = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: definition('Synthetic channel neighbour', CHANNEL_NEIGHBOUR_SLUG) });
  await approve(ports, subject, 2);
  await approve(ports, neighbour, 1);
  const workflow = { id: subject.id, neighbour: neighbour.id };
  // The API run: the owner's own key, straight over HTTP, as the API reference shows it.
  const api = await ports.request('/v1/executions', { as: 'owner', method: 'POST', headers: { 'x-subkit-environment': 'dev' },
    body: { source: 'saved', workflow_id: subject.id, input: {} } });
  const apiId = api?.execution_id ?? null;
  if (apiId) ports.execution(apiId);
  const start = async workflowId => {
    const started = await ports.cli(['workflows', 'run', workflowId, '--environment', 'dev']);
    const executionId = parse(started.stdout)?.execution_id ?? null;
    if (executionId) ports.execution(executionId);
    return { ...cliRow(started), workflowId, executionId };
  };
  const runs = { api: { exit: 0, stderr: '', workflowId: subject.id, executionId: apiId }, cli: await start(subject.id), neighbour: await start(neighbour.id) };
  if (Object.values(runs).some(run => run.exit !== 0 || !run.executionId)) return { workflow, runs };
  // Independent channel: the separately invited administrator reads the history over HTTP and through their own CLI.
  const list = async query => {
    const { status, body } = await ports.probe('/v1/executions?' + new URLSearchParams({ ...query, limit: '100' }), { as: 'reader' });
    return { status, ids: sorted(itemsOf(body).map(row => row.id)) };
  };
  const history = {
    all: await list({ workflow_id: subject.id }),
    cli: await list({ workflow_id: subject.id, request_source: 'cli' }),
    api: await list({ workflow_id: subject.id, request_source: 'api' }),
  };
  const details = {};
  for (const [channel, run] of Object.entries(runs)) {
    const { status, body } = await ports.probe('/v1/executions/' + run.executionId, { as: 'reader' });
    details[channel] = { status, id: body?.id ?? null, workflow_id: body?.workflow_id ?? null, request_source: body?.request_source ?? null };
  }
  const cliList = async source => {
    const run = await ports.cli(['executions', 'list', '--source', source, '--limit', '100', '--json'], { as: 'reader' });
    const rows = parse(run.stdout);
    return { ...cliRow(run), ids: sorted((Array.isArray(rows) ? rows : itemsOf(rows)).map(row => row.id)) };
  };
  const readerCli = { cli: await cliList('cli'), api: await cliList('api') };
  return { workflow, runs, history, details, readerCli };
}

function verdictOfStartChannels(seen) {
  const { workflow, runs, history, details, readerCli } = seen;
  const failed = Object.entries(runs).find(([, run]) => run.exit !== 0 || !run.executionId);
  if (failed) return [`the ${failed[0]} start of ${failed[1].workflowId} failed (exit ${failed[1].exit}: ${failed[1].stderr})`];
  const problems = [];
  const ids = Object.values(runs).map(run => run.executionId);
  if (new Set(ids).size !== ids.length) problems.push(`the three runs share execution IDs ${show(ids)}`);
  const wanted = { all: [runs.api.executionId, runs.cli.executionId], cli: [runs.cli.executionId], api: [runs.api.executionId] };
  for (const [filter, want] of Object.entries(wanted)) {
    const got = history[filter];
    const label = filter === 'all' ? `workflow_id=${workflow.id}` : `workflow_id=${workflow.id}&request_source=${filter}`;
    if (got.status !== 200) problems.push(`the reader read the history with ${label} as HTTP ${got.status}`);
    else if (!same(got.ids, want)) problems.push(`the history with ${label} returned ${show(got.ids)} instead of ${show(sorted(want))}`);
  }
  const channels = { api: ['api', workflow.id], cli: ['cli', workflow.id], neighbour: ['cli', workflow.neighbour] };
  for (const [channel, [source, workflowId]] of Object.entries(channels)) {
    const row = details[channel];
    if (row.status !== 200 || row.id !== runs[channel].executionId)
      problems.push(`the reader reopened the ${channel} run ${runs[channel].executionId} as HTTP ${row.status} with ID ${show(row.id)}`);
    else {
      if (row.request_source !== source) problems.push(`the ${channel} run ${row.id} records request source ${show(row.request_source)} instead of ${source}`);
      if (row.workflow_id !== workflowId) problems.push(`the ${channel} run ${row.id} belongs to workflow ${show(row.workflow_id)} instead of ${workflowId}`);
    }
  }
  const inList = { cli: [runs.cli.executionId, runs.neighbour.executionId], api: [runs.api.executionId] };
  const outList = { cli: [runs.api.executionId], api: [runs.cli.executionId, runs.neighbour.executionId] };
  for (const source of ['cli', 'api']) {
    const row = readerCli[source];
    if (row.exit !== 0) { problems.push(`the reader's executions list --source ${source} exited ${row.exit}: ${row.stderr}`); continue; }
    const missing = inList[source].filter(id => !row.ids.includes(id)), extra = outList[source].filter(id => row.ids.includes(id));
    if (missing.length) problems.push(`the reader's executions list --source ${source} misses ${show(missing)}`);
    if (extra.length) problems.push(`the reader's executions list --source ${source} also lists ${show(extra)} of the other channel`);
  }
  return problems;
}

export async function exercise(index, ports) {
  return [connectorMetadata, installerPin, draftRun, startChannels][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfConnectorMetadata, verdictOfInstallerPin, verdictOfDraftRun, verdictOfStartChannels][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
