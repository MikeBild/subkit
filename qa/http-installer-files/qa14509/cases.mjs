// QA-14509 http journeys (Windows PowerShell installer, clearing a file category). `exercise` does I/O only
// through injected ports and records what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.get(path, as)                  an anonymous GET on the Engine: {status, contentType, bytes: Uint8Array}
//   ports.call(path, {as, method, body}) Engine JSON HTTP as a named principal: {status, body}
//   ports.download(path, as)             a binary GET in the named person's browser session (how a person downloads a
//                                        file; an API-key download waits for an Egress approval):
//                                        {status, bytes: Uint8Array, code, message}
// Principals: "writer" (the bootstrap owner's own key, writes every fixture) and "reader" (a separately invited
// member, the independent HTTP readback). The installer is public: "operator" and "reader" read it anonymously.
import {createHash, randomUUID} from 'node:crypto';

export const ids = [
  'engine-installer-powershell-retains-windows-binary-and-destination',
  'files-clear-category-removes-filter-match',
];
export const expected = [
  'The Windows route serves a PowerShell script that selects the Windows x64 executable and a user-local Programs destination.',
  'Clearing the previous category assigns the default other category, removes the prior filter match, and keeps the original downloadable.',
];

export const WINDOWS_ASSET = 'subkit-windows-x64.exe';
// The documented default category of an object without a named one.
export const DEFAULT_CATEGORY = 'other';
export const CATEGORY = 'qa14509-intake-project';
export const CONTENT = 'Synthetic QA14509 intake file: category control.\n';

const text = bytes => new TextDecoder().decode(bytes);
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sameBytes = (left, right) => left != null && right != null && left.length === right.length && sha256(left) === sha256(right);
const show = value => JSON.stringify(value);

// ---- What a PowerShell installer script selects (pure) ----

// The release assets the script assigns to a variable, e.g. `$asset = "subkit-windows-x64.exe"`.
export function selectedAssets(script) {
  return [...new Set([...script.matchAll(/^\s*\$[A-Za-z_][\w]*\s*=\s*["'](subkit-[a-z0-9-]+(?:\.exe)?)["']\s*$/gim)].map(match => match[1]))];
}

// The default install destinations the script builds from a per-user base folder (`$env:LOCALAPPDATA`) or a
// machine-wide one (`$env:ProgramFiles`, `${env:ProgramFiles(x86)}`), e.g. `LOCALAPPDATA:Programs\subkit`.
export function destinations(script) {
  return [...script.matchAll(/Join-Path\s+\$\{?env:(LOCALAPPDATA|ProgramFiles(?:\(x86\))?|APPDATA|USERPROFILE)\}?\s+["']([^"']+)["']/gi)]
    .map(match => match[1] + ':' + match[2]);
}

// A PowerShell script, not the POSIX shell installer and not an HTML or JSON error page.
export const isPowerShell = script => !/^#!/.test(script) && /\$env:/.test(script) && !/^\s*[<{]/.test(script);

// ---- 1. The Windows installer, read twice ----

async function powershellInstaller(ports) {
  const first = await ports.get('/install.ps1', 'operator');
  const second = await ports.get('/install.ps1', 'reader');
  const read = response => {
    const script = text(response.bytes);
    return {status: response.status, contentType: response.contentType, bytes: response.bytes.length, sha256: sha256(response.bytes),
      powershell: isPowerShell(script), assets: selectedAssets(script), destinations: destinations(script),
      pin: script.match(/^\s*if \(-not \$SubkitVersion\) \{ \$SubkitVersion = "([^"]*)" \}/m)?.[1] ?? null};
  };
  return {first: read(first), second: read(second), same: sameBytes(first.bytes, second.bytes)};
}

function verdictOfPowershellInstaller({first, second, same}) {
  const problems = [];
  for (const [label, read] of [['first', first], ['second', second]]) {
    if (read.status !== 200) { problems.push(`the ${label} GET /install.ps1 answered HTTP ${read.status}`); continue; }
    if (!/^text\/plain/.test(read.contentType ?? '')) problems.push(`the ${label} GET /install.ps1 answered content type ${show(read.contentType)} instead of text/plain`);
    if (!read.powershell) problems.push(`the ${label} GET /install.ps1 did not answer a PowerShell script`);
    if (show(read.assets) !== show([WINDOWS_ASSET])) problems.push(`the ${label} script selects the assets ${show(read.assets)} instead of ${show([WINDOWS_ASSET])}`);
    const local = read.destinations.filter(path => /^LOCALAPPDATA:Programs\\/i.test(path));
    const machine = read.destinations.filter(path => /^ProgramFiles/i.test(path));
    if (!local.length) problems.push(`the ${label} script has no user-local Programs destination under $env:LOCALAPPDATA (destinations ${show(read.destinations)})`);
    if (machine.length) problems.push(`the ${label} script installs into a machine-wide folder: ${show(machine)}`);
  }
  if (problems.length) return problems;
  if (!same) problems.push(`the two reads of /install.ps1 differ (sha256 ${first.sha256}, ${first.bytes} bytes and sha256 ${second.sha256}, ${second.bytes} bytes)`);
  return problems;
}

// ---- 2. Clearing a file's category ----

async function clearCategory(ports) {
  const status = reply => ({http: reply.status, code: reply.body?.code ?? null});
  const filtered = async category => {
    const reply = await ports.call('/v1/files?category=' + encodeURIComponent(category), {as: 'reader'});
    return {http: reply.status, ids: reply.status === 200 ? (reply.body?.items ?? []).map(file => file.id).sort() : null};
  };
  const created = await ports.call('/v1/files/inline', {as: 'writer', method: 'POST', body: {
    filename: `QA14509 category control ${randomUUID().slice(0, 8)}.txt`, content_type: 'text/plain',
    content_base64: Buffer.from(CONTENT).toString('base64'),
  }});
  const id = created.body?.id ?? null;
  if (created.status !== 201 || !id) return {created: status(created), id};
  const set = await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {category: CATEGORY}});
  const before = await filtered(CATEGORY);
  const named = await ports.call('/v1/files/' + id, {as: 'reader'});
  const clear = await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {category: null}});
  const after = await filtered(CATEGORY);
  const reopened = await ports.call('/v1/files/' + id, {as: 'reader'});
  const content = await ports.download('/v1/files/' + id + '/content', 'reader');
  const original = new TextEncoder().encode(CONTENT);
  return {created: status(created), id, category: CATEGORY, set: status(set), before, named: {http: named.status, category: named.body?.category ?? null},
    clear: status(clear), after,
    reopened: {http: reopened.status, id: reopened.body?.id ?? null, category: reopened.body?.category ?? null, status: reopened.body?.status ?? null},
    content: {http: content.status, code: content.code ?? null, message: content.message ?? null, sha256: sha256(content.bytes), bytes: content.bytes.length, original: sha256(original), same: sameBytes(content.bytes, original)}};
}

function verdictOfClearCategory(seen) {
  const problems = [];
  if (seen.created.http !== 201 || !seen.id) return [`uploading the file answered HTTP ${seen.created.http} ${seen.created.code ?? ''}`.trim()];
  if (seen.set.http !== 200) return [`setting the category ${seen.category} answered HTTP ${seen.set.http} ${seen.set.code ?? ''}`.trim()];
  if (seen.before.http !== 200) return [`the reader's filter category=${seen.category} answered HTTP ${seen.before.http}`];
  if (show(seen.before.ids) !== show([seen.id])) problems.push(`before clearing, the reader's filter category=${seen.category} listed ${show(seen.before.ids)} instead of the file ${seen.id}`);
  if (seen.named.category !== seen.category) problems.push(`before clearing, the reader saw the category ${show(seen.named.category)} instead of ${show(seen.category)}`);
  if (seen.clear.http !== 200) return [...problems, `clearing the category answered HTTP ${seen.clear.http} ${seen.clear.code ?? ''}`.trim()];
  if (seen.after.http !== 200) problems.push(`after clearing, the reader's filter category=${seen.category} answered HTTP ${seen.after.http}`);
  else if (seen.after.ids.includes(seen.id)) problems.push(`after clearing, the reader's filter category=${seen.category} still lists the file ${seen.id}`);
  if (seen.reopened.http !== 200) problems.push(`after clearing, the reader's GET /v1/files/${seen.id} answered HTTP ${seen.reopened.http}`);
  else {
    if (seen.reopened.id !== seen.id) problems.push(`after clearing, the reader reopened the id ${show(seen.reopened.id)} instead of ${seen.id}`);
    if (seen.reopened.category !== DEFAULT_CATEGORY) problems.push(`after clearing, the file has the category ${show(seen.reopened.category)} instead of the default ${show(DEFAULT_CATEGORY)}`);
  }
  if (seen.content.http !== 200) problems.push(`after clearing, the reader's download of the file answered HTTP ${seen.content.http} ${seen.content.code ?? ''} ${seen.content.message ?? ''}`.trim());
  else if (!seen.content.same) problems.push(`after clearing, the reader downloaded ${seen.content.bytes} bytes (sha256 ${seen.content.sha256}) instead of the original (sha256 ${seen.content.original})`);
  return problems;
}

export async function exercise(index, ports) {
  return [powershellInstaller, clearCategory][index](ports);
}

export function judge(index, observation) {
  const problems = [verdictOfPowershellInstaller, verdictOfClearCategory][index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
