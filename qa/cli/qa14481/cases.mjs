// QA-14481 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args, {on})                         the signed CLI as the workspace owner, through the recording
//                                                 proxy of workspace `on` ("source" by default, or "target"):
//                                                 {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.prompt(args, {on, until, send})          the same CLI on a terminal: waits for `until`, types `send`,
//                                                 answers {exit, prompted, transcript, calls}
//   ports.request(path, {as, on, method, body})   HTTP as "owner" or as the separately invited "reader" of
//                                                 workspace `on`; throws on a non-2xx answer
//   ports.probe(path, {as, on, method, body})     the same call, answering {status, code, body} instead of throwing
//   ports.download(path, {as, on})                HTTP bytes: {status, size, sha256}
//   ports.file(name, content)                     writes a fixture file into the case folder, answers its path
//   ports.digest(content)                         SHA-256 hex of a string or buffer
//   ports.execution(id)                           claims an execution for the Engine-log check
export const ids = [
  'cli-knowledge-source-lifecycle',
  'cli-package-transfer-and-reconcile-local-changes',
  'cli-recover-from-wrong-workflow-input-type',
  'cli-rename-file-at-openapi-unicode-length-limit',
];
export const expected = [
  'After the rename, the single-item read returns the original source ID with the new name. After a confirmed delete, the same read returns HTTP 404.',
  'Only the selected artifacts and their required dependency are imported. Cancelling installs nothing; a repeated import and a conflict do not overwrite local changes.',
  'An invalid input type returns HTTP 400 input_schema_violation and leaves no new execution. The corrected input succeeds and leaves exactly one execution.',
  'A filename of exactly 255 characters is saved, including multibyte characters. A 256-character attempt receives HTTP 400 bad_request and preserves the accepted name and bytes.',
];

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr, calls }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400), calls });
const statusOf = (calls, method, pattern) => calls.filter(call => call.method === method && pattern.test(call.path)).map(call => call.status);

// ---- 1. Knowledge source lifecycle ----

const SOURCE_NAME = 'Synthetic returns handbook';
const RENAMED = 'Synthetic returns handbook (curated)';

async function knowledgeLifecycle(ports) {
  // topic.md, not index.md: the root index only names a bundle.
  const path = ports.file('knowledge/topic.md', '# Synthetic returns handbook\n\nReturns are accepted within 30 days.\n');
  const createRun = await ports.cli(['knowledge-sources', 'create', '--file', path, '--name', SOURCE_NAME, '--json']);
  const created = parse(createRun.stdout);
  const create = { ...cliRow(createRun), id: created?.id ?? null, name: created?.name ?? null };
  if (!create.id) return { create };
  const renameRun = await ports.cli(['knowledge-sources', 'patch', create.id, '--name', RENAMED]);
  const renamed = parse(renameRun.stdout);
  const rename = { ...cliRow(renameRun), id: renamed?.id ?? null, name: renamed?.name ?? null };
  // Independent channel: a separately invited administrator reads the single source over HTTP.
  const item = '/v1/knowledge-sources/' + create.id;
  const view = read => ({ status: read.status, code: read.code, id: read.body?.id ?? null, name: read.body?.name ?? null });
  const afterRename = view(await ports.probe(item, { as: 'reader' }));
  // The curator's supported HTTP delete, then the same single-item read and the inventory.
  const removal = await ports.probe(item, { as: 'owner', method: 'DELETE' });
  const afterDelete = view(await ports.probe(item, { as: 'reader' }));
  const listed = (await ports.request('/v1/knowledge-sources?limit=100', { as: 'reader' })).items.some(row => row.id === create.id);
  return { create, rename, afterRename, removal: { status: removal.status, body: removal.body }, afterDelete, listed };
}

function verdictOfKnowledge(seen) {
  const { create, rename, afterRename, removal, afterDelete } = seen;
  if (create.exit !== 0 || !create.id) return [`knowledge-sources create failed (exit ${create.exit}: ${create.stderr})`];
  const problems = [];
  if (rename.exit !== 0 || rename.name !== RENAMED) problems.push(`knowledge-sources patch --name answered exit ${rename.exit} with name ${rename.name}`);
  if (afterRename.status !== 200 || afterRename.id !== create.id || afterRename.name !== RENAMED)
    problems.push(`after the rename the reader's single-item read answered HTTP ${afterRename.status} with ID ${afterRename.id} and name ${afterRename.name} instead of ${create.id} named ${RENAMED}`);
  if (removal.status !== 200 || !same(removal.body, { deleted: true }))
    problems.push(`the HTTP delete answered HTTP ${removal.status} ${JSON.stringify(removal.body)} instead of 200 {"deleted":true}`);
  if (afterDelete.status !== 404) problems.push(`after the delete the same read answered HTTP ${afterDelete.status} (${afterDelete.name}) instead of 404`);
  if (seen.listed) problems.push(`the reader's source inventory still lists ${create.id} after the delete`);
  return problems;
}

// ---- 2. Package transfer and reconciliation of local changes ----

const PREFIX = 'qa14481-zip-';
const SELECTED = PREFIX + 'selected';
const OTHER = PREFIX + 'other';
const KINDS = ['workflow', 'connector', 'skill'];
const PACKAGE_ITEMS = [['connector', PREFIX + 'dependency@dev'], ['skill', PREFIX + 'guide'], ['workflow', PREFIX + 'report']];

async function seedSource(ports) {
  const owner = { as: 'owner', on: 'source', method: 'POST' };
  const connector = (slug, category) => ports.request('/v1/connectors', { ...owner, body: {
    name: PREFIX + slug, slug: PREFIX + slug, driver: 'http', environment: 'dev',
    base_url: 'https://package-qa.invalid', auth_type: 'none', category } });
  const dependency = await connector('dependency', OTHER);
  await connector('kind-decoy', SELECTED);
  const draft = (slug, category, steps) => ports.request('/v1/workflows/drafts', { ...owner, body: {
    definition: { name: PREFIX + slug, slug: PREFIX + slug, steps }, category } });
  await draft('report', SELECTED, [{ id: 'read', kind: 'request', connector_id: dependency.id, method: 'GET', path: '/unused' }]);
  await draft('category-decoy', OTHER, [{ id: 'result', kind: 'transform', language: 'javascript', expression: 'return 7;' }]);
  await ports.request('/v1/skills', { ...owner, body: {
    scope: 'global', title: PREFIX + 'guide', category: SELECTED, body: 'Use the synthetic report for package QA. No service calls.' } });
}

const rows = body => Array.isArray(body) ? body : body?.items ?? [];
async function inventory(ports) {
  const read = async path => rows(await ports.request(path, { as: 'reader', on: 'target' })).map(row => row.id).sort();
  return { workflows: await read('/v1/workflows'), connectors: await read('/v1/connectors'),
    skills: await read('/v1/skills'), installs: await read('/v1/packages/installs') };
}

async function targetState(ports, [workflow, connector, skill]) {
  const read = async path => (await ports.request(path, { as: 'reader', on: 'target' }));
  const flow = await read('/v1/workflows/' + workflow);
  const draft = await read('/v1/workflows/' + workflow + '/draft');
  const linked = await read('/v1/connectors/' + connector);
  const guide = await read('/v1/skills/' + skill);
  return {
    workflow: { id: flow.id, current_version_id: flow.current_version_id ?? null },
    draft: { version_id: draft.version_id, name: draft.definition?.name, connector_id: draft.definition?.steps?.[0]?.connector_id ?? null,
      sha256: ports.digest(JSON.stringify(draft.definition)) },
    connector: { id: linked.id, slug: linked.slug }, skill: { id: guide.id, status: guide.status },
  };
}

const planView = body => body?.plan ? {
  summary: body.plan.summary,
  items: (body.plan.items ?? []).map(item => ({ kind: item.kind, key: item.key, action: item.action })),
} : null;

async function packageTransfer(ports) {
  await seedSource(ports);
  const archive = ports.file('package/selected.zip', '');
  const exportRun = await ports.cli(['packages', 'export', '--out', archive, '--only', 'workflow,skill', '--category', SELECTED, '--json']);
  const exported = parse(exportRun.stdout);
  const exportStep = { ...cliRow(exportRun), sha256: exported?.sha256 ?? null };
  if (exportRun.exit !== 0) return { export: exportStep };
  const importArgs = ['packages', 'import', archive];
  const baseline = await inventory(ports);
  // A person looks at the plan on a terminal and cancels at the confirmation.
  const cancelRun = await ports.prompt(importArgs, { on: 'target', until: 'Apply this plan?', send: '\x03' });
  const afterCancel = await inventory(ports);
  const installRun = await ports.cli([...importArgs, '--yes', '--json'], { on: 'target' });
  const installed = parse(installRun.stdout);
  const install = { ...cliRow(installRun), plan: planView(installed), result: installed?.result
    ? { summary: installed.result.summary, install_id: installed.result.install_id ?? null } : null };
  const afterInstall = await inventory(ports);
  const installId = install.result?.install_id;
  const detail = installId ? await ports.probe('/v1/packages/installs/' + installId, { as: 'reader', on: 'target' }) : null;
  const items = (detail?.body?.items ?? []).map(item => ({ kind: item.kind, key: item.item_key, local_id: item.local_id }));
  const local = KINDS.map(kind => items.find(item => item.kind === kind)?.local_id ?? null);
  const observation = { export: exportStep, baseline, cancel: { exit: cancelRun.exit, prompted: cancelRun.prompted,
    calls: cancelRun.calls }, afterCancel, install, afterInstall, installItems: items };
  if (local.includes(null)) return observation;
  const imported = await targetState(ports, local);
  const reimport = async () => {
    const run = await ports.cli([...importArgs, '--yes', '--json'], { on: 'target' });
    const body = parse(run.stdout);
    return { ...cliRow(run), plan: planView(body), applied: body ? body.result !== null : null,
      state: await targetState(ports, local), installs: (await inventory(ports)).installs };
  };
  const repeated = await reimport();
  // A local edit of the imported, unpublished workflow on the target.
  const draftPath = '/v1/workflows/' + local[0] + '/draft';
  const current = await ports.request(draftPath, { as: 'owner', on: 'target' });
  const edit = (definition, version) => ports.probe(draftPath, { as: 'owner', on: 'target', method: 'PUT', body: {
    definition, expected_draft_version_id: version, expected_current_version_id: null, category: SELECTED } });
  const editStatus = (await edit({ ...current.definition, name: 'Synthetic report, edited on the target' }, current.version_id)).status;
  const edited = await targetState(ports, local);
  const conflict = await reimport();
  // Reconciliation: the operator aligns the draft by hand; the same archive then has nothing left to do.
  const reconcileStatus = (await edit(current.definition, edited.draft.version_id)).status;
  const reconciled = await targetState(ports, local);
  const settled = await reimport();
  return { ...observation, imported, repeated, edit: { status: editStatus }, edited, conflict,
    reconcile: { status: reconcileStatus }, reconciled, settled };
}

function verdictOfPackage(seen) {
  const { export: exported, baseline, afterCancel, install, afterInstall } = seen;
  if (exported.exit !== 0) return [`packages export failed (exit ${exported.exit}: ${exported.stderr})`];
  const problems = [];
  const wanted = PACKAGE_ITEMS.map(([kind, key]) => kind + ' ' + key).sort();
  if (!seen.cancel.prompted) problems.push(`the interactive import never asked "Apply this plan?" (exit ${seen.cancel.exit})`);
  else if (seen.cancel.exit === null) problems.push('the interactive import did not end after the cancel key');
  if (!same(afterCancel, baseline)) problems.push(`cancelling changed the target inventory from ${JSON.stringify(baseline)} to ${JSON.stringify(afterCancel)}`);
  if (statusOf(seen.cancel.calls, 'POST', /\/v1\/packages\/import\/apply$/).length) problems.push('cancelling still called the import apply endpoint');
  if (install.exit !== 0 || !install.result) return [...problems, `packages import --yes failed (exit ${install.exit}: ${install.stderr})`];
  const planned = (install.plan?.items ?? []).map(item => item.kind + ' ' + item.key).sort();
  if (!same(planned, wanted)) problems.push(`the import plan lists [${planned}] instead of [${wanted}]`);
  if (install.result.summary?.create !== 3 || install.result.summary?.failed !== 0)
    problems.push(`the import result is ${JSON.stringify(install.result.summary)} instead of 3 created and 0 failed`);
  const installed = seen.installItems.map(item => item.kind + ' ' + item.key).sort();
  if (!same(installed, wanted)) problems.push(`the reader's install record lists [${installed}] instead of [${wanted}]`);
  for (const [kind, plural] of [['workflow', 'workflows'], ['connector', 'connectors'], ['skill', 'skills']]) {
    const added = afterInstall[plural].filter(id => !baseline[plural].includes(id));
    const local = seen.installItems.find(item => item.kind === kind)?.local_id;
    if (!same(added, local ? [local] : [])) problems.push(`the target gained ${plural} [${added}] instead of only the imported ${kind} ${local}`);
  }
  const installs = afterInstall.installs.filter(id => !baseline.installs.includes(id));
  if (!same(installs, [install.result.install_id])) problems.push(`the target gained install records [${installs}] instead of ${install.result.install_id}`);
  if (!seen.imported) return [...problems, 'the reader cannot open every imported item'];
  const { imported, repeated, edited, conflict, reconciled, settled } = seen;
  if (imported.draft.connector_id !== imported.connector.id)
    problems.push(`the imported workflow calls connector ${imported.draft.connector_id}, not the target's ${imported.connector.id}`);
  if (imported.workflow.current_version_id !== null) problems.push('the unpublished workflow arrived published');
  const keepsLocal = (label, step, state) => {
    if (step.applied !== false) problems.push(`the ${label} import applied a plan (exit ${step.exit}, ${JSON.stringify(step.plan?.summary)})`);
    if (!same(step.state, state)) problems.push(`the ${label} import changed the target from ${JSON.stringify(state)} to ${JSON.stringify(step.state)}`);
    if (!same(step.installs, afterInstall.installs)) problems.push(`the ${label} import changed the install records to [${step.installs}]`);
  };
  if (repeated.plan?.summary?.unchanged !== 3) problems.push(`the repeated import plans ${JSON.stringify(repeated.plan?.summary)} instead of 3 unchanged`);
  keepsLocal('repeated', repeated, imported);
  if (seen.edit.status !== 200 || edited.draft.name !== 'Synthetic report, edited on the target')
    return [...problems, `the local edit answered HTTP ${seen.edit.status} and reads ${edited.draft.name}`];
  const workflowAction = conflict.plan?.items.find(item => item.kind === 'workflow')?.action;
  if (workflowAction !== 'conflict') problems.push(`after the local edit the import plans the workflow as ${workflowAction}, not conflict`);
  keepsLocal('conflicting', conflict, edited);
  if (seen.reconcile.status !== 200 || reconciled.draft.sha256 !== imported.draft.sha256)
    problems.push(`aligning the draft by hand answered HTTP ${seen.reconcile.status} without restoring the imported definition`);
  else {
    if (settled.plan?.summary?.unchanged !== 3) problems.push(`after the alignment the import plans ${JSON.stringify(settled.plan?.summary)} instead of 3 unchanged`);
    keepsLocal('reconciled', settled, reconciled);
  }
  return problems;
}

// ---- 3. Wrong workflow input type ----

const TYPED_WORKFLOW = {
  slug: 'qa14481-typed-input', name: 'Synthetic typed input', trigger: { kind: 'request' },
  input_schema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'], additionalProperties: false },
  steps: [{ kind: 'transform', id: 'echo', language: 'javascript', expression: 'return { accepted: input.input };' }],
};
const VALID_INPUT = { code: 'Delivery 0017 · 東京 ✓' };
const EXECUTIONS = /^\/v1\/executions$/;

async function wrongInputType(ports) {
  const workflow = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: TYPED_WORKFLOW });
  const history = async () => (await ports.request('/v1/executions?workflow_id=' + workflow.id, { as: 'reader' })).items.map(row => row.id);
  const run = input => ports.cli(['workflows', 'run', workflow.id, '--input', JSON.stringify(input)]);
  const before = await history();
  const refused = await run({ code: 17 });
  const afterInvalid = await history();
  const retried = await run(VALID_INPUT);
  const body = parse(retried.stdout);
  const id = body?.execution_id ?? null;
  if (id) ports.execution(id);
  const detail = id ? await ports.probe('/v1/executions/' + id, { as: 'reader' }) : null;
  const final = await history();
  return {
    workflow: workflow.id, before,
    invalid: { ...cliRow(refused), statuses: statusOf(refused.calls, 'POST', EXECUTIONS),
      schemaViolation: /input_schema_violation/.test(refused.stdout + refused.stderr) },
    afterInvalid,
    retry: { ...cliRow(retried), statuses: statusOf(retried.calls, 'POST', EXECUTIONS), id, output: body?.output ?? null,
      read: detail && { status: detail.status, state: detail.body?.status ?? null } },
    final,
  };
}

function verdictOfInputType(seen) {
  const { invalid, retry } = seen;
  const problems = [];
  if (!same(invalid.statuses, [400])) problems.push(`the number input was answered HTTP [${invalid.statuses}] instead of 400`);
  if (!invalid.schemaViolation) problems.push(`the refusal does not name input_schema_violation (exit ${invalid.exit}: ${invalid.stderr})`);
  if (invalid.exit === 0) problems.push('the CLI exited 0 for the refused input');
  if (!same(seen.afterInvalid, seen.before)) problems.push(`the refused input left executions [${seen.afterInvalid}] where there were [${seen.before}]`);
  if (retry.exit !== 0 || !same(retry.statuses, [200]) || !retry.id)
    return [...problems, `the corrected input failed (exit ${retry.exit}, HTTP [${retry.statuses}]: ${retry.stderr})`];
  if (retry.read?.status !== 200 || retry.read.state !== 'succeeded') problems.push(`the reader reads the retry as ${JSON.stringify(retry.read)}, not succeeded`);
  if (!same(retry.output, { accepted: VALID_INPUT })) problems.push(`the retry answered ${JSON.stringify(retry.output)} instead of the Unicode input ${JSON.stringify(VALID_INPUT)}`);
  if (!same(seen.final, [...seen.before, retry.id])) problems.push(`the history lists [${seen.final}] instead of exactly the retry ${retry.id}`);
  return problems;
}

// ---- 4. File rename at the 255-character limit ----

// 255 Unicode characters, all in the Basic Multilingual Plane, so code points and UTF-16 units agree.
export const LIMIT_NAME = 'É東'.repeat(125) + 'Ø.txt';
export const OVER_LIMIT = 'ñ' + LIMIT_NAME;
const ORIGINAL_NAME = 'boundary-original.txt';
const FILE_CONTENT = 'Synthetic file name boundary\n';

async function renameAtLimit(ports) {
  const path = ports.file(ORIGINAL_NAME, FILE_CONTENT);
  const uploaded = await ports.cli(['files', 'upload', path, '--json']);
  const id = parse(uploaded.stdout)?.id ?? null;
  const upload = { ...cliRow(uploaded), id };
  if (!id) return { upload };
  // Independent channel: the reader reads the record and downloads the bytes after every request.
  const read = async () => {
    const meta = await ports.probe('/v1/files/' + id, { as: 'reader' });
    const bytes = await ports.download('/v1/files/' + id + '/content', { as: 'reader' });
    return { status: meta.status, id: meta.body?.id ?? null, filename: meta.body?.filename ?? null, bytes: bytes.status === 200 ? bytes.sha256 : bytes.status };
  };
  const before = await read();
  const rename = async filename => {
    const run = await ports.cli(['files', 'patch', id, '--filename', filename, '--json']);
    return { ...cliRow(run), statuses: statusOf(run.calls, 'PATCH', /^\/v1\/files\/[^/]+$/),
      badRequest: /bad_request/.test(run.stdout + run.stderr) };
  };
  const accepted = await rename(LIMIT_NAME);
  const afterAccepted = await read();
  const refused = await rename(OVER_LIMIT);
  const afterRefused = await read();
  return { upload, local: ports.digest(FILE_CONTENT), before, accepted, afterAccepted, refused, afterRefused };
}

function verdictOfRename(seen) {
  const { upload, before, accepted, afterAccepted, refused, afterRefused } = seen;
  if (upload.exit !== 0 || !upload.id) return [`files upload failed (exit ${upload.exit}: ${upload.stderr})`];
  const problems = [];
  const expect = filename => ({ status: 200, id: upload.id, filename, bytes: seen.local });
  if (!same(before, expect(ORIGINAL_NAME))) problems.push(`before the rename the reader reads ${JSON.stringify(before)}`);
  if (accepted.exit !== 0 || !same(accepted.statuses, [200]))
    problems.push(`the 255-character rename answered exit ${accepted.exit} with HTTP [${accepted.statuses}] instead of 200 (${accepted.stderr})`);
  if (!same(afterAccepted, expect(LIMIT_NAME)))
    problems.push(`after the 255-character rename the reader reads ${JSON.stringify({ ...afterAccepted, filename: afterAccepted.filename && [...afterAccepted.filename].length + ' characters' })}`);
  if (!same(refused.statuses, [400]) || !refused.badRequest || refused.exit === 0)
    problems.push(`the 256-character rename answered exit ${refused.exit} with HTTP [${refused.statuses}]${refused.badRequest ? '' : ' without bad_request'} instead of a 400 bad_request refusal`);
  if (!same(afterRefused, expect(LIMIT_NAME)))
    problems.push(`after the 256-character attempt the reader reads ${JSON.stringify({ ...afterRefused, filename: afterRefused.filename && [...afterRefused.filename].length + ' characters' })} instead of the accepted name and bytes`);
  return problems;
}

export async function exercise(index, ports) {
  return [knowledgeLifecycle, packageTransfer, wrongInputType, renameAtLimit][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfKnowledge, verdictOfPackage, verdictOfInputType, verdictOfRename][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
