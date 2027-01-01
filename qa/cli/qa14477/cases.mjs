// QA-14477 cli journeys. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args)                               the signed CLI as the workspace owner, through the recording
//                                                 proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as | key, method, body})  HTTP as "owner", as the separately invited "reader" or with a
//                                                 key issued inside the case; throws on a non-2xx answer
//   ports.probe(path, {as | key, method, body})    the same call, answering {status, code, body} instead of throwing
//   ports.download(path, {as | key})               HTTP bytes: {status, size, sha256}
//   ports.file(name, content)                     writes a fixture file into the case folder, answers its path
//   ports.digest(content)                         SHA-256 hex of a string or buffer
//   ports.secret(value)                           withholds a one-time value from every receipt
export const ids = [
  'cli-force-retransmission-of-known-content',
  'cli-issue-least-privilege-key-once',
  'cli-knowledge-restore-bundle',
];
export const expected = [
  'Uploading a previously delivered file again with --no-dedup transfers its bytes anew, answers with the existing file and says that the content already existed; the inventory still holds exactly one active file with that content, unchanged and downloadable with the same SHA-256.',
  'A named key works for workflow reads and cannot change workflows. The key value is shown only at issuance.',
  'After the reimport and the restore, the source ID stays the same. The third version is current and its content hash equals that of the first version.',
];

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr, calls }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400), calls });
const fileView = row => row && ({ id: row.id ?? null, status: row.status ?? null, size_bytes: row.size_bytes ?? null, sha256: row.sha256 ?? null });

// The record's own fields plus the marker with which an upload names reused content.
const recordView = row => row && ({ ...fileView(row), filename: row.filename ?? null, version: row.version ?? null, created_at: row.created_at ?? null });
const uploadView = row => row && ({ ...fileView(row), dedup: row.dedup ?? null });

const UPLOAD = /^\/v1\/files\/([^/]+)\/upload$/;
// Larger than the CLI's 5 MiB inline limit, so the upload takes the sha256 dedup path that --no-dedup skips.
const DELIVERY_BYTES = 6 * 1024 * 1024 + 4099;
function deliveryContent() {
  const bytes = Buffer.alloc(DELIVERY_BYTES);
  let state = 0x14477;
  for (let at = 0; at < bytes.length; at++) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    bytes[at] = state >>> 24;
  }
  return bytes;
}

async function retransmission(ports) {
  const content = deliveryContent();
  const path = ports.file('delivery/quarterly-delivery.bin', content);
  const upload = async flags => {
    const run = await ports.cli(['files', 'upload', path, '--json', ...flags]);
    return { ...cliRow(run), file: uploadView(parse(run.stdout)) };
  };
  const reader = async id => {
    const read = await ports.probe('/v1/files/' + id, { as: 'reader' });
    return read.status === 200 ? recordView(read.body) : { status: read.status, code: read.code };
  };
  const first = await upload([]);
  // Control: a plain repeat is the deduplicated path the forced transfer has to bypass.
  const repeated = await upload([]);
  const before = first.file?.id ? await reader(first.file.id) : null;
  const forced = await upload(['--no-dedup']);
  // The same transfer without --json: what the operator reads.
  const textRun = await ports.cli(['files', 'upload', path, '--no-dedup']);
  const forcedText = { ...cliRow(textRun), stdout: String(textRun.stdout ?? '').slice(0, 400) };
  // The temporary uploads the forced bytes were sent to, as named by the upload requests themselves.
  const slots = [...forced.calls, ...forcedText.calls]
    .map(call => call.method === 'PUT' && call.path.match(UPLOAD)?.[1]).filter(Boolean);
  const ids = [first.file?.id, repeated.file?.id, forced.file?.id, ...slots].filter(Boolean);
  // Independent channel: a separately invited administrator reads every record and the forced bytes.
  const reread = {};
  for (const id of new Set(ids)) reread[id] = await reader(id);
  const bytes = forced.file?.id ? await ports.download('/v1/files/' + forced.file.id + '/content', { as: 'reader' }) : null;
  const inventory = (await ports.request('/v1/files?limit=100', { as: 'reader' })).items
    .filter(row => row.sha256 === ports.digest(content)).map(row => row.id).sort();
  return {
    local: { size: content.length, sha256: ports.digest(content) },
    first, repeated, before, forced, forcedText, slots, reread, forcedBytes: bytes, inventory,
  };
}

const PROBE_WORKFLOW = {
  slug: 'qa14477-inventory-tally', name: 'Synthetic inventory tally', trigger: { kind: 'request' },
  steps: [{ kind: 'transform', id: 'tally', language: 'javascript', expression: 'return { total: 3 };' }],
};
const KEY_NAME = 'qa14477-inventory-reader';

async function leastPrivilegeKey(ports) {
  const workflow = await ports.request('/v1/workflows', { as: 'owner', method: 'POST', body: PROBE_WORKFLOW });
  const run = await ports.cli(['apikeys', 'create', '--name', KEY_NAME, '--scopes', 'workflow:read']);
  const issued = parse(run.stdout);
  const plaintext = typeof issued?.plaintext_key === 'string' ? issued.plaintext_key : null;
  if (plaintext) ports.secret(plaintext);
  const issuance = { ...cliRow(run), id: issued?.id ?? null, name: issued?.name ?? null, plaintextShown: Boolean(plaintext) };
  const holds = text => Boolean(plaintext) && String(text ?? '').includes(plaintext);
  // The saved grants, read independently by the other administrator.
  const keysPage = await ports.probe('/v1/identity/api-keys', { as: 'reader' });
  const saved = keysPage.body?.items?.find(row => row.id === issuance.id) ?? null;
  const cliList = await ports.cli(['apikeys', 'list', '--json']);
  const listed = parse(cliList.stdout);
  const workflowPath = '/v1/workflows/' + workflow.id;
  const before = await ports.request(workflowPath, { as: 'reader' });
  const access = { list: null, detail: null, write: null };
  if (plaintext) {
    const list = await ports.probe('/v1/workflows', { key: plaintext });
    access.list = { status: list.status, sees: Boolean(list.body?.items?.some(row => row.id === workflow.id)) };
    access.detail = { status: (await ports.probe(workflowPath, { key: plaintext })).status };
    const write = await ports.probe(workflowPath + '/metadata', { key: plaintext, method: 'PATCH', body: { name: 'Unauthorized rename' } });
    access.write = { status: write.status, code: write.code };
  }
  const after = await ports.request(workflowPath, { as: 'reader' });
  // Control: the same write by the administrator persists, so the refusal was about the key, not the request.
  const control = await ports.probe(workflowPath + '/metadata', { as: 'owner', method: 'PATCH', body: { name: 'Administrator rename' } });
  const controlled = await ports.request(workflowPath, { as: 'reader' });
  return {
    workflow: { id: workflow.id, name: workflow.name }, issuance,
    saved: saved && { id: saved.id, name: saved.name, scopes: saved.scopes ?? null },
    inventory: { status: keysPage.status, plaintextVisible: holds(JSON.stringify(keysPage.body)) },
    cliList: { ...cliRow(cliList), listed: Array.isArray(listed) && listed.some(row => row.id === issuance.id),
      plaintextVisible: holds(cliList.stdout) || holds(cliList.stderr) },
    access,
    names: { before: before.name, after: after.name, control: control.status, controlled: controlled.name },
  };
}

const TOPIC_V1 = '# Synthetic returns policy\n\nReturns are accepted within 30 days with the original receipt.\n';
const TOPIC_V2 = '# Synthetic returns policy\n\nReturns are accepted within 14 days; store credit only.\n';
const SLUG = 'qa14477-returns-policy';

async function knowledgeRestore(ports) {
  // topic.md, not index.md: the root index only names the bundle.
  const topic = ports.file('bundle/topic.md', TOPIC_V1);
  const folder = topic.slice(0, -'/topic.md'.length);
  const importBundle = async () => {
    const run = await ports.cli(['knowledge-sources', 'import', folder, '--slug', SLUG, '--json']);
    const body = parse(run.stdout);
    return { ...cliRow(run), outcome: body?.outcome ?? null, id: body?.knowledge_source?.id ?? null };
  };
  const first = await importBundle();
  ports.file('bundle/topic.md', TOPIC_V2);
  const second = await importBundle();
  const restoreRun = first.id
    ? await ports.cli(['knowledge-sources', 'restore', first.id, '--to', '1', '--json'])
    : { exit: null, stdout: '', stderr: 'no source to restore', calls: [] };
  const restoredBody = parse(restoreRun.stdout);
  const restore = { ...cliRow(restoreRun), version: restoredBody?.version ?? null, id: restoredBody?.knowledge_source?.id ?? null };
  const id = first.id;
  if (!id) return { first, second, restore, sources: [], history: null, versions: {} };
  // Independent channel: the reader's history, every stored version and the source inventory.
  const sources = (await ports.request('/v1/knowledge-sources?limit=100', { as: 'reader' })).items
    .filter(row => row.slug === SLUG).map(row => row.id);
  const page = await ports.probe('/v1/knowledge-sources/' + id + '/history', { as: 'reader' });
  const history = page.body && { total: page.body.total,
    items: page.body.items.map(row => ({ version: row.version, current: row.current, content_hash: row.content_hash })) };
  const versions = {};
  for (const version of [1, 2, 3]) {
    const detail = await ports.probe('/v1/knowledge-sources/' + id + '/history/' + version, { as: 'reader' });
    versions[version] = detail.status === 200
      ? { content_hash: detail.body.content_hash, current: detail.body.current,
        documents: detail.body.documents.map(doc => ({ path: doc.path, sha256: ports.digest(doc.content) })) }
      : { status: detail.status };
  }
  return {
    first, second, restore, sources, history, versions,
    local: { v1: ports.digest(TOPIC_V1), v2: ports.digest(TOPIC_V2) },
  };
}

export async function exercise(index, ports) {
  return [retransmission, leastPrivilegeKey, knowledgeRestore][index](ports);
}

function verdictOfRetransmission(seen) {
  const problems = [];
  const { first, repeated, forced, local } = seen;
  if (first.exit !== 0 || !first.file?.id) return [`the first delivery failed (exit ${first.exit}: ${first.stderr})`];
  if (forced.exit !== 0 || !forced.file?.id) return [`the forced upload with --no-dedup failed (exit ${forced.exit}: ${forced.stderr})`];
  if (seen.forcedText.exit !== 0) return [`the forced upload without --json failed (exit ${seen.forcedText.exit}: ${seen.forcedText.stderr})`];
  const earlier = first.file.id;
  if (first.file.dedup === true) problems.push('the first delivery was marked as already existing');
  for (const [label, run] of [['forced upload', forced], ['forced upload without --json', seen.forcedText]]) {
    const sent = run.calls.filter(call => call.method === 'PUT' && UPLOAD.test(call.path) && call.status < 300);
    if (sent.length !== 1) problems.push(`the ${label} sent its bytes ${sent.length} times instead of once`);
  }
  if (repeated.exit !== 0 || repeated.file?.id !== earlier)
    problems.push(`the plain repeat answered ${repeated.file?.id} (exit ${repeated.exit}) instead of the earlier record ${earlier}`);
  if (forced.file.id !== earlier) problems.push(`--no-dedup answered ${forced.file.id} instead of the existing file ${earlier}`);
  if (forced.file.dedup !== true) problems.push(`the JSON answer does not say that the content already existed (dedup ${forced.file.dedup})`);
  const text = seen.forcedText.stdout;
  if (!text.includes('already existed') || !text.includes(earlier) || /\buploaded\b/.test(text))
    problems.push(`the text answer does not name ${earlier} as already existing: ${JSON.stringify(text)}`);
  // The temporary uploads are gone and never reported as a result.
  for (const slot of seen.slots.filter(id => id !== earlier)) {
    if (seen.reread[slot]?.status !== 404) problems.push(`the temporary upload ${slot} still reads as ${JSON.stringify(seen.reread[slot])}`);
    if (text.includes(slot)) problems.push(`the text answer names the temporary upload ${slot}`);
  }
  const row = seen.reread[earlier];
  if (!row?.id) problems.push(`the reader cannot open the existing file ${earlier}`);
  else {
    if (!same(row, seen.before)) problems.push(`the existing file changed from ${JSON.stringify(seen.before)} to ${JSON.stringify(row)}`);
    if (row.status !== 'ready') problems.push(`the existing file reads as ${row.status}, not ready`);
    if (row.sha256 !== local.sha256 || row.size_bytes !== local.size)
      problems.push(`the existing file reads ${row.size_bytes} bytes with SHA-256 ${row.sha256} instead of ${local.size} bytes with ${local.sha256}`);
  }
  if (seen.forcedBytes?.status !== 200 || seen.forcedBytes.sha256 !== local.sha256 || seen.forcedBytes.size !== local.size)
    problems.push(`the answered file downloads as ${JSON.stringify(seen.forcedBytes)} instead of ${local.size} bytes with ${local.sha256}`);
  if (!same(seen.inventory, [earlier]))
    problems.push(`the file inventory with this content lists [${seen.inventory}] instead of only ${earlier}`);
  return problems;
}

function verdictOfKey(seen) {
  const { issuance, saved, access, names } = seen;
  if (issuance.exit !== 0 || !issuance.id) return [`apikeys create failed (exit ${issuance.exit}: ${issuance.stderr})`];
  const problems = [];
  if (!issuance.plaintextShown) problems.push('the issuance did not show the key value');
  if (!saved) problems.push(`the reader's key inventory (HTTP ${seen.inventory.status}) lacks key ${issuance.id}`);
  else {
    if (saved.name !== KEY_NAME) problems.push(`the saved key is named ${saved.name}, not ${KEY_NAME}`);
    if (!same(saved.scopes, ['workflow:read'])) problems.push(`the saved key grants ${JSON.stringify(saved.scopes)}, not ["workflow:read"]`);
  }
  if (seen.inventory.plaintextVisible) problems.push('the HTTP key inventory shows the key value again');
  if (seen.cliList.exit !== 0 || !seen.cliList.listed) problems.push(`apikeys list (exit ${seen.cliList.exit}) does not list key ${issuance.id}`);
  if (seen.cliList.plaintextVisible) problems.push('apikeys list shows the key value again');
  if (issuance.plaintextShown) {
    if (access.list?.status !== 200 || !access.list.sees) problems.push(`the key reads the workflow list with ${JSON.stringify(access.list)}, not HTTP 200 with the workflow`);
    if (access.detail?.status !== 200) problems.push(`the key reads the workflow with HTTP ${access.detail?.status}, not 200`);
    if (access.write?.status !== 403) problems.push(`the key's workflow rename answered HTTP ${access.write?.status}, not 403`);
  }
  if (names.after !== names.before) problems.push(`the workflow name changed from ${names.before} to ${names.after} after the key's write`);
  if (names.control !== 200 || names.controlled !== 'Administrator rename')
    problems.push(`the administrator's control rename answered HTTP ${names.control} and reads ${names.controlled}`);
  return problems;
}

function verdictOfKnowledge(seen) {
  const { first, second, restore } = seen;
  if (first.exit !== 0 || !first.id) return [`the first import failed (exit ${first.exit}: ${first.stderr})`];
  const problems = [];
  if (second.exit !== 0) problems.push(`the reimport failed (exit ${second.exit}: ${second.stderr})`);
  if (second.id !== first.id) problems.push(`the reimport answered source ${second.id} instead of ${first.id}`);
  if (second.outcome !== 'updated') problems.push(`the reimport reported ${second.outcome}, not updated`);
  if (restore.exit !== 0) problems.push(`restore --to 1 failed (exit ${restore.exit}: ${restore.stderr})`);
  if (restore.id !== first.id) problems.push(`the restore answered source ${restore.id} instead of ${first.id}`);
  if (restore.version !== 3) problems.push(`the restore created version ${restore.version}, not 3`);
  if (!same(seen.sources, [first.id])) problems.push(`the reader finds sources [${seen.sources}] for the slug instead of only ${first.id}`);
  const rows = seen.history?.items ?? [];
  if (seen.history?.total !== 3 || !same(rows.map(row => row.version), [3, 2, 1]))
    problems.push(`the history lists versions [${rows.map(row => row.version)}] of ${seen.history?.total} instead of [3,2,1]`);
  if (!same(rows.map(row => row.current), [true, false, false]))
    problems.push(`the history marks [${rows.map(row => row.current)}] as current instead of only version 3`);
  const [v1, v2, v3] = [1, 2, 3].map(version => seen.versions[version]);
  if (!v1?.content_hash || !v2?.content_hash || !v3?.content_hash)
    return [...problems, `the reader cannot open every version: ${JSON.stringify(seen.versions)}`];
  if (v3.content_hash !== v1.content_hash) problems.push(`version 3 has content hash ${v3.content_hash}, not version 1's ${v1.content_hash}`);
  if (v2.content_hash === v1.content_hash) problems.push('version 2 has the same content hash as version 1, so the reimport changed nothing');
  // The original bytes, hashed by the harness itself rather than trusted from the Engine's hash.
  const topicOf = version => version.documents.filter(doc => doc.path.endsWith('topic.md')).map(doc => doc.sha256);
  if (!same(topicOf(v1), [seen.local.v1])) problems.push('version 1 does not hold the original topic.md');
  if (!same(topicOf(v2), [seen.local.v2])) problems.push('version 2 does not hold the changed topic.md');
  if (!same(topicOf(v3), [seen.local.v1])) problems.push('version 3 does not hold the original topic.md');
  return problems;
}

export function judge(index, observation) {
  const problems = [verdictOfRetransmission, verdictOfKey, verdictOfKnowledge][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
