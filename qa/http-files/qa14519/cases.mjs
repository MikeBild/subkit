// QA-14519 http journey (a finalize before the upload recovers). `exercise` does I/O only through injected ports
// and records what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body})          Engine JSON HTTP as a named principal: {status, body}
//   ports.raw(path, {as, method, bytes, headers})  raw bytes to the upload slot: {status, text, code}
//   ports.download(path, as)                       a GET in the named person's browser session (how a person
//                                                  downloads a file; an API-key download waits for an Egress
//                                                  approval): {status, text, code}
// Principals: "writer" (the bootstrap owner's own key, writes every fixture) and "reader" (a separately invited
// member, the independent HTTP readback of every judged effect).
import {createHash, randomUUID} from 'node:crypto';

export const ids = [
  'http-file-finalize-before-upload-recovers',
];
export const expected = [
  'apps/engine/src/http/routes/files.ts:251-273,295-311. Finalizing an empty slot reports the missing object without consuming the slot, so normal upload and finalization can recover it.',
];

const show = value => JSON.stringify(value);
const sha = text => createHash('sha256').update(text).digest('hex');
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const answered = (what, seen) => `${what} answered HTTP ${seen.http} ${seen.code ?? ''}`.trim();

// The reader's view of one file.
async function opened(ports, id) {
  const response = await ports.call('/v1/files/' + id, {as: 'reader'});
  return response.status === 200
    ? {http: 200, id: response.body?.id ?? null, status: response.body?.status ?? null, sha256: response.body?.sha256 ?? null}
    : reply(response);
}

// ---- 1. Finalizing an empty slot reports the missing object, and the slot still takes the upload ----

async function finalizeBeforeUpload(ports) {
  // Unique bytes per run: no earlier upload can satisfy the slot by deduplication.
  const data = `Synthetic QA14519 upload after a premature finalize ${randomUUID()}\n`;
  const filename = `QA14519 premature finalize ${randomUUID().slice(0, 8)}.txt`;
  const digest = sha(data);
  const allocated = await ports.call('/v1/files/batch-create', {as: 'writer', method: 'POST', body: {
    files: [{filename, content_type: 'text/plain', size_bytes: Buffer.byteLength(data)}],
  }});
  const grant = allocated.status === 201 ? allocated.body?.files?.[0] ?? null : null;
  const seen = {data, filename, sha256: digest, allocation: reply(allocated),
    grant: grant && {id: grant.id ?? null, upload_url: grant.upload_url ?? null, dedup: grant.dedup ?? null}};
  if (!grant?.id || grant.dedup || !grant.upload_url) return seen;
  const finalize = () => ports.call(`/v1/files/${grant.id}/finalize`, {as: 'writer', method: 'POST', body: {sha256: digest}});
  seen.before = await opened(ports, grant.id);
  const premature = await finalize();
  seen.premature = reply(premature);
  seen.afterPremature = await opened(ports, grant.id);
  const stored = await ports.raw(grant.upload_url, {as: 'writer', method: 'PUT', bytes: data, headers: {...grant.headers}});
  seen.upload = {http: stored.status, code: stored.code};
  const finalized = await finalize();
  seen.finalized = {...reply(finalized), status: finalized.status === 200 ? finalized.body?.status ?? null : null};
  seen.after = await opened(ports, grant.id);
  const content = await ports.download(`/v1/files/${grant.id}/content`, 'reader');
  seen.content = {http: content.status, code: content.code, text: content.text};
  return seen;
}

// The reader opened the slot's own file.
const sameFile = (seen, view) => view.id === seen.grant.id ? [] : [`the reader opened ${show(view.id)} instead of ${seen.grant.id}`];

function verdictOfFinalizeBeforeUpload(seen) {
  if (seen.allocation.http !== 201 || !seen.grant) return [answered('allocating the upload slot', seen.allocation)];
  if (seen.grant.dedup || !seen.grant.upload_url) return [`the upload slot came back as a dedup hit without an upload URL (${show(seen.grant)})`];
  const file = seen.grant.id;
  if (seen.before.http !== 200) return [answered(`the reader's GET /v1/files/${file} before the premature finalize`, seen.before)];
  const problems = [...sameFile(seen, seen.before)];
  if (seen.before.status !== 'pending') problems.push(`before the premature finalize, the reader saw the file as ${show(seen.before.status)} instead of "pending"`);
  // The missing object is reported as the documented 404 not_found.
  if (seen.premature.http !== 404 || seen.premature.code !== 'not_found')
    problems.push(`${answered('finalizing the empty slot', seen.premature)} instead of 404 not_found`);
  // The slot is not consumed: the independent reader still sees the same pending file.
  if (seen.afterPremature.http !== 200) problems.push(answered(`after the premature finalize, the reader's GET /v1/files/${file}`, seen.afterPremature));
  else if (seen.afterPremature.status !== 'pending') problems.push(`after the premature finalize, the reader saw the file as ${show(seen.afterPremature.status)} instead of "pending"`);
  // Normal upload and finalization recover it.
  if (seen.upload.http !== 200) return [...problems, answered('after the premature finalize, uploading the bytes', seen.upload)];
  if (seen.finalized.http !== 200) problems.push(answered('finalizing after the upload', seen.finalized));
  else if (seen.finalized.status !== 'ready') problems.push(`finalizing after the upload answered status ${show(seen.finalized.status)} instead of "ready"`);
  if (seen.after.http !== 200) problems.push(answered(`after the recovery, the reader's GET /v1/files/${file}`, seen.after));
  else {
    problems.push(...sameFile(seen, seen.after).filter(problem => !problems.includes(problem)));
    if (seen.after.status !== 'ready') problems.push(`after the recovery, the reader saw the file as ${show(seen.after.status)} instead of "ready"`);
    else if (seen.after.sha256 !== seen.sha256) problems.push(`after the recovery, the reader saw SHA-256 ${seen.after.sha256} instead of ${seen.sha256}`);
  }
  if (seen.content.http !== 200) problems.push(answered(`after the recovery, the reader's download of /v1/files/${file}/content`, seen.content));
  else if (seen.content.text !== seen.data) problems.push(`the reader's download returned ${show(seen.content.text)} instead of ${show(seen.data)}`);
  return problems;
}

const steps = [finalizeBeforeUpload];
const verdicts = [verdictOfFinalizeBeforeUpload];

export async function exercise(index, ports) {
  return steps[index](ports);
}

export function judge(index, observation) {
  const problems = verdicts[index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
