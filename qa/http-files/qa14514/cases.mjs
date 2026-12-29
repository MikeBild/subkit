// QA-14514 http journeys (clearing a description, the twenty-version content history, an empty metadata patch,
// the human description filter). `exercise` does I/O only through injected ports and records what it saw;
// `judge` is the pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body}) Engine JSON HTTP as a named principal: {status, body}
//   ports.download(path, as)             a binary GET in the named person's browser session (how a person downloads a
//                                        file; an API-key download waits for an Egress approval):
//                                        {status, bytes: Uint8Array, code, message}
// Principals: "writer" (the bootstrap owner's own key, writes every fixture) and "reader" (a separately invited
// member, the independent HTTP readback of every judged effect).
import {createHash, randomUUID} from 'node:crypto';

export const ids = [
  'files-clear-description-removes-search-match',
  'files-content-history-retains-twenty-earlier-versions',
  'files-empty-metadata-patch-preserves-record',
  'files-human-description-filter-excludes-cleared',
];
export const expected = [
  'Clearing an existing description removes the description-only search hit and keeps the file identity and name.',
  'After 21 replacements, version 22 is current, versions 21 through 2 remain, and version 1 has aged out.',
  'An empty PATCH returns 400 bad_request without changing a file. A subsequent nonempty metadata edit is independently readable.',
  'A manual description appears under the human filter and clearing it removes the file from that filter while retaining its identity.',
];

// Documented: "The newest 20 earlier versions are kept" (GET /v1/files/{id}/versions).
export const REPLACEMENTS = 21;
export const RETAINED_EARLIER = 20;

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sameBytes = (left, right) => left != null && right != null && left.length === right.length && sha256(left) === sha256(right);
const show = value => JSON.stringify(value);
const encode = text => new TextEncoder().encode(text);
const base64 = text => Buffer.from(text).toString('base64');
// A lowercase token that appears nowhere else in the workspace.
const token = label => label + randomUUID().replaceAll('-', '').slice(0, 12);
const reply = response => ({http: response.status, code: response.body?.code ?? null});
// The fields a metadata edit could change, as the reader sees them.
const record = response => response.status === 200
  ? {http: 200, id: response.body?.id ?? null, filename: response.body?.filename ?? null, description: response.body?.description ?? null,
    description_source: response.body?.description_source ?? null, category: response.body?.category ?? null,
    version: response.body?.version ?? null, sha256: response.body?.sha256 ?? null, updated_at: response.body?.updated_at ?? null}
  : {http: response.status, code: response.body?.code ?? null};

async function upload(ports, filename, content) {
  const created = await ports.call('/v1/files/inline', {as: 'writer', method: 'POST', body: {
    filename, content_type: 'text/plain', content_base64: base64(content),
  }});
  return {created: reply(created), id: created.status === 201 ? created.body?.id ?? null : null};
}

// The ids of a reader's file list, or null when the list was refused.
async function listed(ports, query) {
  const response = await ports.call('/v1/files?' + new URLSearchParams({...query, limit: '100'}), {as: 'reader'});
  return {http: response.status, ids: response.status === 200 ? (response.body?.items ?? []).map(file => file.id).sort() : null};
}

const uploadFailed = seen => `uploading the file answered HTTP ${seen.created.http} ${seen.created.code ?? ''}`.trim();
const answered = (what, seen) => `${what} answered HTTP ${seen.http} ${seen.code ?? ''}`.trim();

// ---- 1. Clearing a description removes its search hit ----

async function clearDescription(ports) {
  const term = token('qa14514term');
  const filename = `QA14514 description control ${randomUUID().slice(0, 8)}.txt`;
  const {created, id} = await upload(ports, filename, `Synthetic QA14514 intake file ${randomUUID()}.\n`);
  if (!id) return {created, id};
  const description = 'Synthetic intake note ' + term;
  // The term is in neither the name nor the content type nor the category: only the description can match it.
  const unset = await listed(ports, {q: term});
  const set = reply(await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {description}}));
  const before = await listed(ports, {q: term});
  const described = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  const clear = reply(await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {description: null}}));
  const after = await listed(ports, {q: term});
  const reopened = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  return {created, id, filename, term, description, unset, set, before, described, clear, after, reopened};
}

function verdictOfClearDescription(seen) {
  if (!seen.id) return [uploadFailed(seen)];
  const problems = [];
  if (seen.unset.http !== 200) return [answered(`the reader's search q=${seen.term} before the description`, seen.unset)];
  if (seen.unset.ids.length) problems.push(`before the description was set, the reader's search q=${seen.term} already listed ${show(seen.unset.ids)}`);
  if (seen.set.http !== 200) return [...problems, answered('setting the description', seen.set)];
  if (seen.before.http !== 200) return [...problems, answered(`the reader's search q=${seen.term}`, seen.before)];
  if (show(seen.before.ids) !== show([seen.id])) problems.push(`with the description set, the reader's search q=${seen.term} listed ${show(seen.before.ids)} instead of the file ${seen.id}`);
  if (seen.described.description !== seen.description) problems.push(`with the description set, the reader saw the description ${show(seen.described.description)} instead of ${show(seen.description)}`);
  if (seen.clear.http !== 200) return [...problems, answered('clearing the description', seen.clear)];
  if (seen.after.http !== 200) problems.push(answered(`after clearing, the reader's search q=${seen.term}`, seen.after));
  else if (seen.after.ids.includes(seen.id)) problems.push(`after clearing, the reader's search q=${seen.term} still lists the file ${seen.id}`);
  if (seen.reopened.http !== 200) problems.push(answered(`after clearing, the reader's GET /v1/files/${seen.id}`, seen.reopened));
  else {
    if (seen.reopened.id !== seen.id) problems.push(`after clearing, the reader reopened the id ${show(seen.reopened.id)} instead of ${seen.id}`);
    if (seen.reopened.filename !== seen.filename) problems.push(`after clearing, the file is named ${show(seen.reopened.filename)} instead of ${show(seen.filename)}`);
    if (seen.reopened.description !== null) problems.push(`after clearing, the file still has the description ${show(seen.reopened.description)}`);
  }
  return problems;
}

// ---- 2. The content history keeps the twenty newest earlier versions ----

async function contentHistory(ports) {
  const filename = `QA14514 history control ${randomUUID().slice(0, 8)}.txt`;
  // Every version has distinct bytes: identical content elsewhere in the workspace is refused as a duplicate.
  const run = randomUUID();
  const contents = Array.from({length: REPLACEMENTS + 1}, (_, index) => `Synthetic QA14514 annex ${run}, version ${index + 1}.\n`);
  const {created, id} = await upload(ports, filename, contents[0]);
  if (!id) return {created, id};
  const replaced = [];
  for (let version = 2; version <= REPLACEMENTS + 1; version++) {
    const response = await ports.call('/v1/files/' + id + '/replace', {as: 'writer', method: 'POST', body: {
      filename, content_type: 'text/plain', content_base64: base64(contents[version - 1]),
    }});
    replaced.push({...reply(response), id: response.body?.id ?? null, version: response.body?.version ?? null});
    if (response.status !== 200) break;
  }
  const history = await ports.call('/v1/files/' + id + '/versions', {as: 'reader'});
  const reopened = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  const content = await ports.download('/v1/files/' + id + '/content', 'reader');
  const current = encode(contents[REPLACEMENTS]);
  return {created, id, replaced,
    expectedSha256: contents.map(text => sha256(encode(text))),
    history: history.status === 200
      ? {http: 200, items: (history.body?.items ?? []).map(item => ({version: item.version, current: item.current, sha256: item.sha256 ?? null}))}
      : reply(history),
    reopened,
    content: {http: content.status, code: content.code ?? null, message: content.message ?? null, bytes: content.bytes.length,
      sha256: sha256(content.bytes), expected: sha256(current), same: sameBytes(content.bytes, current)}};
}

function verdictOfContentHistory(seen) {
  if (!seen.id) return [uploadFailed(seen)];
  const problems = [];
  for (const [index, row] of seen.replaced.entries()) {
    const version = index + 2;
    if (row.http !== 200) return [answered(`replacement ${index + 1} (version ${version})`, row)];
    if (row.id !== seen.id) problems.push(`replacement ${index + 1} answered the id ${show(row.id)} instead of ${seen.id}`);
    if (row.version !== version) problems.push(`replacement ${index + 1} answered version ${show(row.version)} instead of ${version}`);
  }
  if (seen.replaced.length !== REPLACEMENTS) problems.push(`only ${seen.replaced.length} of ${REPLACEMENTS} replacements ran`);
  const newest = REPLACEMENTS + 1;
  if (seen.history.http !== 200) problems.push(answered(`the reader's GET /v1/files/${seen.id}/versions`, seen.history));
  else {
    const versions = seen.history.items.map(item => item.version);
    const wanted = Array.from({length: RETAINED_EARLIER + 1}, (_, index) => newest - index);
    if (show(versions) !== show(wanted)) problems.push(`the reader's history listed the versions ${show(versions)} instead of ${show(wanted)} (newest first)`);
    if (versions.includes(1)) problems.push('version 1 is still in the history after ' + REPLACEMENTS + ' replacements');
    const current = seen.history.items.filter(item => item.current).map(item => item.version);
    if (show(current) !== show([newest])) problems.push(`the history marks ${show(current)} as current instead of [${newest}]`);
    for (const item of seen.history.items) {
      const wantedSha = seen.expectedSha256[item.version - 1];
      if (item.sha256 !== null && wantedSha && item.sha256 !== wantedSha) problems.push(`the history's version ${item.version} has sha256 ${item.sha256} instead of the uploaded ${wantedSha}`);
    }
  }
  if (seen.reopened.http !== 200) problems.push(answered(`the reader's GET /v1/files/${seen.id}`, seen.reopened));
  else {
    if (seen.reopened.id !== seen.id) problems.push(`the reader reopened the id ${show(seen.reopened.id)} instead of ${seen.id}`);
    if (seen.reopened.version !== newest) problems.push(`the reader's file has the current version ${show(seen.reopened.version)} instead of ${newest}`);
  }
  if (seen.content.http !== 200) problems.push(`the reader's download of the file answered HTTP ${seen.content.http} ${seen.content.code ?? ''} ${seen.content.message ?? ''}`.trim());
  else if (!seen.content.same) problems.push(`the reader downloaded ${seen.content.bytes} bytes (sha256 ${seen.content.sha256}) instead of version ${newest} (sha256 ${seen.content.expected})`);
  return problems;
}

// ---- 3. An empty metadata patch is refused without a change ----

async function emptyPatch(ports) {
  const filename = `QA14514 empty edit control ${randomUUID().slice(0, 8)}.txt`;
  const {created, id} = await upload(ports, filename, `Synthetic QA14514 empty edit fixture ${randomUUID()}.\n`);
  if (!id) return {created, id};
  const description = 'Synthetic recovered description ' + token('qa14514edit');
  const before = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  const empty = await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {}});
  const after = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  const edit = reply(await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {description}}));
  const edited = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  return {created, id, filename, description, before, empty: {...reply(empty), message: empty.body?.message ?? null}, after, edit, edited};
}

function verdictOfEmptyPatch(seen) {
  if (!seen.id) return [uploadFailed(seen)];
  if (seen.before.http !== 200) return [answered(`the reader's GET /v1/files/${seen.id} before the empty PATCH`, seen.before)];
  const problems = [];
  if (seen.empty.http !== 400 || seen.empty.code !== 'bad_request') problems.push(`the empty PATCH answered HTTP ${seen.empty.http} ${show(seen.empty.code)} instead of 400 "bad_request"`);
  if (seen.after.http !== 200) problems.push(answered(`after the empty PATCH, the reader's GET /v1/files/${seen.id}`, seen.after));
  else if (show(seen.after) !== show(seen.before)) problems.push(`the empty PATCH changed the file from ${show(seen.before)} to ${show(seen.after)}`);
  if (seen.edit.http !== 200) return [...problems, answered('the description edit after the empty PATCH', seen.edit)];
  if (seen.edited.http !== 200) problems.push(answered(`after the edit, the reader's GET /v1/files/${seen.id}`, seen.edited));
  else {
    if (seen.edited.id !== seen.id) problems.push(`after the edit, the reader reopened the id ${show(seen.edited.id)} instead of ${seen.id}`);
    if (seen.edited.description !== seen.description) problems.push(`after the edit, the reader saw the description ${show(seen.edited.description)} instead of ${show(seen.description)}`);
    if (seen.edited.filename !== seen.filename) problems.push(`after the edit, the file is named ${show(seen.edited.filename)} instead of ${show(seen.filename)}`);
  }
  return problems;
}

// ---- 4. The human description filter drops a cleared description ----

async function humanFilter(ports) {
  const name = token('qa14514human');
  const filename = `QA14514 provenance ${name}.txt`;
  const {created, id} = await upload(ports, filename, `Synthetic QA14514 provenance contents ${randomUUID()}.\n`);
  if (!id) return {created, id};
  const description = 'Synthetic manual description';
  // The unique name narrows the human filter to this file; the description does not contain it.
  const set = reply(await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {description}}));
  const before = await listed(ports, {description_source: 'human', q: name});
  const described = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  const clear = reply(await ports.call('/v1/files/' + id, {as: 'writer', method: 'PATCH', body: {description: null}}));
  const after = await listed(ports, {description_source: 'human', q: name});
  const unfiltered = await listed(ports, {q: name});
  const reopened = record(await ports.call('/v1/files/' + id, {as: 'reader'}));
  return {created, id, filename, name, description, set, before, described, clear, after, unfiltered, reopened};
}

function verdictOfHumanFilter(seen) {
  if (!seen.id) return [uploadFailed(seen)];
  if (seen.set.http !== 200) return [answered('saving the manual description', seen.set)];
  const filter = `description_source=human&q=${seen.name}`;
  const problems = [];
  if (seen.before.http !== 200) return [answered(`the reader's filter ${filter}`, seen.before)];
  if (show(seen.before.ids) !== show([seen.id])) problems.push(`with the manual description, the reader's filter ${filter} listed ${show(seen.before.ids)} instead of the file ${seen.id}`);
  if (seen.described.description !== seen.description) problems.push(`with the manual description, the reader saw the description ${show(seen.described.description)} instead of ${show(seen.description)}`);
  if (seen.clear.http !== 200) return [...problems, answered('clearing the description', seen.clear)];
  if (seen.after.http !== 200) problems.push(answered(`after clearing, the reader's filter ${filter}`, seen.after));
  else if (seen.after.ids.includes(seen.id)) problems.push(`after clearing, the reader's filter ${filter} still lists the file ${seen.id}`);
  if (seen.unfiltered.http !== 200) problems.push(answered(`after clearing, the reader's search q=${seen.name}`, seen.unfiltered));
  else if (show(seen.unfiltered.ids) !== show([seen.id])) problems.push(`after clearing, the reader's unfiltered search q=${seen.name} listed ${show(seen.unfiltered.ids)} instead of the retained file ${seen.id}`);
  if (seen.reopened.http !== 200) problems.push(answered(`after clearing, the reader's GET /v1/files/${seen.id}`, seen.reopened));
  else {
    if (seen.reopened.id !== seen.id) problems.push(`after clearing, the reader reopened the id ${show(seen.reopened.id)} instead of ${seen.id}`);
    if (seen.reopened.filename !== seen.filename) problems.push(`after clearing, the file is named ${show(seen.reopened.filename)} instead of ${show(seen.filename)}`);
    if (seen.reopened.description !== null) problems.push(`after clearing, the file still has the description ${show(seen.reopened.description)}`);
  }
  return problems;
}

const steps = [clearDescription, contentHistory, emptyPatch, humanFilter];
const verdicts = [verdictOfClearDescription, verdictOfContentHistory, verdictOfEmptyPatch, verdictOfHumanFilter];

export async function exercise(index, ports) {
  return steps[index](ports);
}

export function judge(index, observation) {
  const problems = verdicts[index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
