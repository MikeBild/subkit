// QA-14523 http journeys. `exercise` does I/O only through injected ports and records what it saw; `judge` is the
// pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body})           Engine JSON HTTP as a named principal: {status, body}
//   ports.raw(path, {as, method, bytes, headers})  raw bytes to an upload slot: {status, code}
//   ports.download(path)                           a GET in the reader's browser session (an API-key download waits
//                                                  for an Egress approval): {status, code, text}
// Principals: "member" (an invited member, writes everything), "member-readback" (a second, separately issued key of
// the same member, for the personal setup choices) and "reader" (another invited member, the independent readback).
import {createHash, randomUUID} from 'node:crypto';

export const ids = [
  'http-file-finalize-repeat-preserves-content',
  'http-setup-connector-suggestions-boundary',
  'http-setup-first-job-boundary',
  'intake-body-edit-rejects-empty-replacement-without-changing-original',
];
export const expected = [
  'apps/engine/src/http/routes/files.ts:263-273,294-300; apps/engine/src/files/service/intake.ts:304-309. A second finalize reports a conflict after publication and neither changes the content version nor makes the file unreadable.',
  'A 50-slug service selection round-trips; a 51-slug replacement is rejected and preserves the previous selection.',
  'A 120-character first-job suggestion round-trips exactly; a 121-character replacement is rejected and preserves it.',
  'A valid body edit changes the working body while retaining the original. An empty replacement returns 400 bad_request and leaves the edited record intact.',
];

const show = value => JSON.stringify(value);
const same = (left, right) => show(left) === show(right);
const sha = text => createHash('sha256').update(text).digest('hex');
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const answered = (what, seen) => `${what} answered HTTP ${seen.http} ${seen.code ?? ''}`.trim();
const refusedAs = (what, seen, http, code) =>
  seen.http === http && seen.code === code ? [] : [`${answered(what, seen)} instead of ${http} ${code}`];
// The named fields of a 200 answer; a refusal keeps its status and code.
const view = (response, fields) => response.status === 200
  ? {http: 200, ...Object.fromEntries(fields.map(field => [field, response.body?.[field] ?? null]))}
  : reply(response);
const changes = (when, wanted, seen) => Object.keys(wanted)
  .filter(field => !same(seen[field], wanted[field]))
  .map(field => `${when} the reader saw ${field} ${show(seen[field])} instead of ${show(wanted[field])}`);

// ---- 1. A second finalize leaves the published file alone ----

const FILE_FIELDS = ['id', 'status', 'version', 'sha256'];

async function readFile(ports, id) {
  const file = view(await ports.call('/v1/files/' + id, {as: 'reader'}), FILE_FIELDS);
  const content = await ports.download(`/v1/files/${id}/content`);
  return {file, content: {http: content.status, code: content.code, text: content.text}};
}

async function repeatedFinalize(ports) {
  // Unique bytes per run, so no earlier upload can satisfy the slot by deduplication.
  const run = randomUUID();
  const data = `Synthetic QA14523 released content ${run}\n`;
  const allocated = await ports.call('/v1/files/batch-create', {as: 'member', method: 'POST', body: {
    files: [{filename: `QA14523 repeated finalize ${run.slice(0, 8)}.txt`, content_type: 'text/plain', size_bytes: Buffer.byteLength(data)}],
  }});
  const grant = allocated.body?.files?.[0];
  const seen = {data, sha256: sha(data), allocated: {...reply(allocated), id: grant?.id ?? null}};
  if (allocated.status !== 201 || !grant?.upload_url) return seen;
  const finalize = () => ports.call(`/v1/files/${grant.id}/finalize`, {as: 'member', method: 'POST', body: {sha256: seen.sha256}});
  const uploaded = await ports.raw(grant.upload_url, {as: 'member', method: 'PUT', bytes: data, headers: {...grant.headers}});
  seen.uploaded = {http: uploaded.status, code: uploaded.code};
  if (uploaded.status !== 200) return seen;
  seen.first = reply(await finalize());
  if (seen.first.http !== 200) return seen;
  seen.before = await readFile(ports, grant.id);
  seen.second = reply(await finalize());
  seen.after = await readFile(ports, grant.id);
  return seen;
}

const unreadable = (when, {file, content}, data) => [
  ...(file.http === 200 ? [] : [answered(`${when} the reader's read of the file`, file)]),
  ...(content.http !== 200 ? [answered(`${when} the reader's download`, content)]
    : content.text !== data ? [`${when} the reader downloaded ${show(content.text)} instead of ${show(data)}`] : []),
];

function verdictOfRepeatedFinalize({data, sha256, allocated, uploaded, first, before, second, after}) {
  if (!uploaded) return [answered('allocating the upload slot', allocated)];
  if (!first) return [answered('uploading the bytes', uploaded)];
  if (!before) return [answered('the first finalize', first)];
  const published = {id: allocated.id, status: 'ready', sha256};
  const early = 'before the second finalize', late = 'after the second finalize';
  const unpublished = [...unreadable(early, before, data), ...(before.file.http === 200 ? changes(early, published, before.file) : [])];
  if (unpublished.length) return unpublished;
  return [
    ...refusedAs('the second finalize', second, 409, 'conflict'),
    ...unreadable(late, after, data),
    ...(after.file.http === 200 ? changes(late, {...published, version: before.file.version}, after.file) : []),
  ];
}

// ---- 2. and 3. A setup choice at its published maximum ----

// The oversized replacement shares no slug and no character with the saved value, so a truncated or partly stored
// replacement cannot pass for the preserved one.
const slugs = (label, length) => Array.from({length}, (_, index) => `${label}-${String(index).padStart(2, '0')}`);
const SERVICES = {field: 'services', unit: 'slugs', valid: slugs('synthetic-service', 50), oversized: slugs('oversized-service', 51)};
const FIRST_JOB = {field: 'first_job', unit: 'characters', valid: 'É'.repeat(119) + '界', oversized: 'x'.repeat(120) + 'Z'};

const boundary = ({field, unit, valid, oversized}) => async ports => {
  const path = '/v1/identity/me/setup';
  const save = async value => reply(await ports.call(path, {as: 'member', method: 'PUT', body: {[field]: value}}));
  const read = async () => view(await ports.call(path, {as: 'member-readback'}), [field, 'updated_at']);
  const seen = {field, unit, valid, oversized, initial: await read()};
  seen.saved = await save(valid);
  seen.before = await read();
  seen.replaced = await save(oversized);
  seen.after = await read();
  return seen;
};

function verdictOfBoundary({field, unit, valid, oversized, saved, before, replaced, after}) {
  const held = (when, seen) => seen.http !== 200 ? [answered(`${when} the second key's read`, seen)]
    : same(seen[field], valid) ? [] : [`${when} the second key read ${show(seen[field])} instead of ${show(valid)}`];
  if (saved.http !== 200) return [answered(`saving ${valid.length} ${unit}`, saved)];
  const lost = held(`after saving ${valid.length} ${unit}`, before);
  if (lost.length) return lost;
  const replacement = `the replacement with ${oversized.length} ${unit}`;
  return [...refusedAs(replacement, replaced, 400, 'bad_request'), ...held(`after ${replacement}`, after)];
}

// ---- 4. An empty body replacement leaves the edited note alone ----

const ITEM_FIELDS = ['id', 'title', 'body', 'note', 'state', 'category', 'version', 'original_snapshot'];

async function emptyBodyEdit(ports) {
  const run = randomUUID();
  const original = `Original synthetic body ${run}`;
  const revised = `Revised text · São Tomé 東京 ${run}`;
  const created = await ports.call('/v1/intake/items', {as: 'member', method: 'POST', body: {
    title: `QA14523 editable note ${run.slice(0, 8)}`, body: original, captured_at: new Date().toISOString(), client_request_id: randomUUID(),
  }});
  const seen = {original, revised, created: {...reply(created), id: created.body?.id ?? null}};
  if (created.status !== 201) return seen;
  const path = '/v1/intake/items/' + created.body.id;
  const read = async () => view(await ports.call(path, {as: 'reader'}), ITEM_FIELDS);
  const edit = async (expected_version, body) => reply(await ports.call(path, {as: 'member', method: 'PATCH', body: {expected_version, body}}));
  seen.collected = await read();
  if (seen.collected.http !== 200) return seen;
  seen.edited = await edit(seen.collected.version, revised);
  if (seen.edited.http !== 200) return seen;
  seen.before = await read();
  if (seen.before.http !== 200) return seen;
  // The current version: only the empty body can be the reason for the refusal.
  seen.emptied = await edit(seen.before.version, '');
  seen.after = await read();
  return seen;
}

function verdictOfEmptyBodyEdit({original, revised, created, collected, edited, before, emptied, after}) {
  if (!collected) return [answered('collecting the note', created)];
  if (collected.http !== 200) return [answered("the reader's read of the collected note", collected)];
  if (edited.http !== 200) return [answered('the valid body edit', edited)];
  if (before.http !== 200) return [answered("after the valid edit the reader's read", before)];
  const wrong = [
    ...(collected.original_snapshot?.body === original ? [] : [`the collected note holds the original ${show(collected.original_snapshot)} instead of body ${show(original)}`]),
    ...changes('after the valid edit', {id: created.id, body: revised, original_snapshot: collected.original_snapshot}, before),
  ];
  if (wrong.length) return wrong;
  const {http, ...record} = before;
  return [
    ...refusedAs('the empty replacement', emptied, 400, 'bad_request'),
    ...(after.http === 200 ? changes('after the empty replacement', record, after) : [answered("after the empty replacement the reader's read", after)]),
  ];
}

const steps = [repeatedFinalize, boundary(SERVICES), boundary(FIRST_JOB), emptyBodyEdit];
const verdicts = [verdictOfRepeatedFinalize, verdictOfBoundary, verdictOfBoundary, verdictOfEmptyBodyEdit];

export async function exercise(index, ports) {
  return steps[index](ports);
}

export function judge(index, observation) {
  const problems = verdicts[index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
