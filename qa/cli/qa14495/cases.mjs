// QA-14495 cli journey. `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.cli(args)                                the signed CLI as the workspace owner, through the recording
//                                                  proxy: {exit, stdout, stderr, calls: [{method, path, status}]}
//   ports.request(path, {as | key, method, body})   HTTP as "owner" or as the separately invited "reader";
//                                                  throws on a non-2xx answer
//   ports.content(path, {as})                       raw bytes over HTTP: {status, bytes}
//   ports.receiver                                 a loopback HTTP endpoint the connectors point at: {url}
//   ports.file(name, content)                      writes a fixture file into the case folder, answers its path
//   ports.digest(content)                          SHA-256 hex of a string or buffer
export const ids = ['cli-share-existing-file-with-second-owner'];
export const expected = [
  'Attach one existing file to two real resources without duplicating the object or changing its bytes.',
];

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const cliRow = ({ exit, stderr }) => ({ exit, stderr: String(stderr ?? '').slice(0, 400) });
const rows = value => (Array.isArray(value) ? value : value?.items ?? []);

// ---- 1. Share one stored document with a second owning resource ----

// Binary on purpose: NUL, CR/LF and 0xFF bytes survive only a byte-exact store and download.
export const DOCUMENT = Buffer.from([0x00, 0x53, 0x48, 0x49, 0x46, 0x54, 0x0d, 0x0a, 0xff, 0xfe, 0x00, 0x14, 0x49, 0x35, 0x0a]);
export const FILENAME = 'shift-receipt-qa14495.bin';

async function shareWithSecondOwner(ports) {
  // Two real owning resources: connectors of the workspace, created by the owner.
  const connector = async (name, slug) => (await ports.request('/v1/connectors', { as: 'owner', method: 'POST', body: {
    name, slug, driver: 'http', environment: 'dev', base_url: ports.receiver.url, auth_type: 'none',
  } })).id;
  const first = 'connector:' + await connector('QA14495 primary file owner', 'qa14495-primary-owner');
  const second = 'connector:' + await connector('QA14495 secondary file owner', 'qa14495-secondary-owner');
  // Independent channel: the separately invited administrator reads every inventory over HTTP.
  const inventory = async () => rows(await ports.request('/v1/files?limit=100', { as: 'reader' }))
    .map(item => ({ id: item.id, filename: item.filename ?? null, sha256: item.sha256 ?? null, size: item.size_bytes ?? null }));
  const linked = async owner => rows(await ports.request('/v1/files?' + new URLSearchParams({ linked_to: owner, limit: '100' }), { as: 'reader' }))
    .map(item => item.id);
  const baseline = await inventory();
  const path = ports.file('share/' + FILENAME, DOCUMENT);
  const upload = await ports.cli(['files', 'upload', path, '--link-to', first, '--json']);
  const uploaded = parse(upload.stdout);
  const id = typeof uploaded?.id === 'string' ? uploaded.id : null;
  const local = { size: DOCUMENT.length, sha256: ports.digest(DOCUMENT) };
  const seen = { local, owners: { first, second }, baseline, upload: { ...cliRow(upload), id } };
  if (!id) return seen;
  seen.before = { first: await linked(first), second: await linked(second) };
  // The existing file is linked to the second owner; no new upload happens here.
  const link = await ports.cli(['files', 'link', id, '--to', second]);
  seen.link = { ...cliRow(link), uploads: link.calls.filter(call => call.method !== 'GET' && !/\/links$/.test(call.path)).length };
  seen.after = { first: await linked(first), second: await linked(second) };
  seen.inventory = await inventory();
  const metadata = await ports.request('/v1/files/' + encodeURIComponent(id), { as: 'reader' });
  seen.metadata = { id: metadata.id ?? null, sha256: metadata.sha256 ?? null, size: metadata.size_bytes ?? null, status: metadata.status ?? null };
  const content = await ports.content('/v1/files/' + encodeURIComponent(id) + '/content', { as: 'reader' });
  seen.content = { status: content.status, size: content.bytes.length, sha256: ports.digest(content.bytes) };
  return seen;
}

function verdictOfShare(seen) {
  const { upload, local } = seen;
  if (upload.exit !== 0 || !upload.id) return [`files upload --link-to ${seen.owners.first} failed (exit ${upload.exit}: ${upload.stderr})`];
  const id = upload.id;
  const list = ids => JSON.stringify(ids);
  if (list(seen.before.first) !== list([id]) || list(seen.before.second) !== list([]))
    return [`before the link the first owner listed ${list(seen.before.first)} and the second ${list(seen.before.second)} instead of [${JSON.stringify(id)}] and []`];
  if (seen.link.exit !== 0) return [`files link ${id} --to ${seen.owners.second} failed (exit ${seen.link.exit}: ${seen.link.stderr})`];
  const problems = [];
  if (seen.link.uploads) problems.push(`files link sent ${seen.link.uploads} write requests besides the link`);
  if (list(seen.after.first) !== list([id])) problems.push(`after the link the first owner lists ${list(seen.after.first)} instead of only ${id}`);
  if (list(seen.after.second) !== list([id])) problems.push(`after the link the second owner lists ${list(seen.after.second)} instead of only ${id}`);
  const before = new Set(seen.baseline.map(item => item.id));
  const added = seen.inventory.filter(item => !before.has(item.id));
  if (list(added.map(item => item.id)) !== list([id]))
    problems.push(`the tenant inventory gained ${list(added.map(item => item.id))} instead of exactly the one stored object ${id}`);
  const copies = seen.inventory.filter(item => item.sha256 === local.sha256 || item.filename === FILENAME).map(item => item.id);
  if (list(copies) !== list([id])) problems.push(`the tenant inventory holds ${list(copies)} for the document instead of one object ${id}`);
  if (seen.metadata.sha256 !== local.sha256 || seen.metadata.size !== local.size)
    problems.push(`the stored metadata reads ${seen.metadata.size} bytes, SHA-256 ${seen.metadata.sha256} instead of ${local.size} bytes, SHA-256 ${local.sha256}`);
  if (seen.content.status !== 200) problems.push(`the reader's content download answered HTTP ${seen.content.status}, not 200`);
  else if (seen.content.sha256 !== local.sha256 || seen.content.size !== local.size)
    problems.push(`the downloaded content has ${seen.content.size} bytes, SHA-256 ${seen.content.sha256} instead of ${local.size} bytes, SHA-256 ${local.sha256}`);
  return problems;
}

export async function exercise(index, ports) {
  return [shareWithSecondOwner][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfShare][index](observation);
  return problems.length
    ? { status: 'failed', expected: expected[index], actual: problems.join('; '), observation }
    : { status: 'passed', expected: expected[index], observation };
}
