// QA-14524 http journeys (a corrected JSON attachment, a redacted credential). `exercise` does I/O only through
// injected ports and records what it saw; `judge` is the pure verdict against the catalog criterion.
//   ports.call(path, {as, method, body})  Engine JSON HTTP as a named principal: {status, body}
//   ports.download(path, as)              a GET in the named person's browser session (how a person downloads a
//                                         file; an API-key download waits for an Egress approval): {status, text, code}
// Principals: "collector" (an invited member, writes every fixture) and "reader" (a second invited member, the
// independent HTTP readback of every judged effect).
import {randomUUID} from 'node:crypto';

export const ids = [
  'intake-collector-recovers-from-invalid-json-attachment',
  'intake-collector-redacts-credential-in-persisted-original',
];
export const expected = [
  'The malformed upload returns HTTP 422 content_type_mismatch and leaves neither an item nor a file. The corrected request stores exactly one item and the exact valid JSON.',
  'Capture a synthetic credential marker and reopen both the captured original and item content to verify redaction.',
];

const show = value => JSON.stringify(value);
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const answered = (what, seen) => `${what} answered HTTP ${seen.http} ${seen.code ?? ''}`.trim();

const ITEMS = '/v1/intake/items', FILES = '/v1/files';

// ---- 1. A malformed JSON attachment leaves nothing behind, and the same request ID takes the corrected bytes ----

// Every id of one of the reader's lists, across all pages.
async function listed(ports, path, query) {
  const found = [];
  let cursor = null;
  do {
    const search = new URLSearchParams({...query, ...(cursor ? {cursor} : {})}).toString();
    const response = await ports.call(path + (search ? '?' + search : ''), {as: 'reader'});
    if (response.status !== 200) return {...reply(response), ids: null};
    found.push(...response.body.items.map(row => row.id));
    cursor = response.body.next_cursor ?? null;
  } while (cursor);
  return {http: 200, code: null, ids: found};
}
const inventory = async ports => ({items: await listed(ports, ITEMS, {}), files: await listed(ports, FILES, {limit: '100'})});
const added = (before, after) => after.ids.filter(id => !before.ids.includes(id));

async function correctMalformedJson(ports) {
  // Unique bytes per run: no earlier upload can satisfy the file by deduplication.
  const batch = randomUUID();
  const malformed = `{"units":,"site":"Kraków","batch":"${batch}"}`;
  const valid = `{"units":3,"site":"Kraków","batch":"${batch}"}`;
  const request = {client_request_id: randomUUID(), captured_at: new Date().toISOString(),
    filename: `QA14524 packing list ${batch.slice(0, 8)}.json`, content_type: 'application/json'};
  const collect = text => ports.call(ITEMS + '/file', {as: 'collector', method: 'POST',
    body: {...request, content_base64: Buffer.from(text).toString('base64')}});
  const seen = {request, malformed, valid, before: await inventory(ports)};
  seen.rejected = reply(await collect(malformed));
  seen.afterRejection = await inventory(ports);
  const corrected = await collect(valid);
  seen.corrected = {...reply(corrected), id: corrected.status === 201 ? corrected.body?.id ?? null : null};
  seen.afterCorrection = await inventory(ports);
  if (!seen.corrected.id) return seen;
  const reopened = await ports.call(`${ITEMS}/${seen.corrected.id}`, {as: 'reader'});
  seen.reopened = reopened.status === 200
    ? {http: 200, code: null, id: reopened.body?.id ?? null, body: reopened.body?.body ?? null, file: reopened.body?.attachment?.file_id ?? null}
    : reply(reopened);
  if (seen.reopened.file) seen.content = await ports.download(`${FILES}/${seen.reopened.file}/content`, 'reader');
  return seen;
}

function verdictOfCorrectMalformedJson(seen) {
  for (const [moment, lists] of [['before the malformed upload', seen.before], ['after the malformed upload', seen.afterRejection], ['after the corrected upload', seen.afterCorrection]])
    for (const [path, list] of [[ITEMS, lists.items], [FILES, lists.files]])
      if (!list.ids) return [answered(`${moment}, the reader's GET ${path}`, list)];
  const problems = [];
  if (seen.rejected.http !== 422 || seen.rejected.code !== 'content_type_mismatch')
    problems.push(`${answered('the malformed upload', seen.rejected)} instead of 422 content_type_mismatch`);
  const leftItems = added(seen.before.items, seen.afterRejection.items), leftFiles = added(seen.before.files, seen.afterRejection.files);
  if (leftItems.length) problems.push(`the malformed upload left the item ${leftItems.join(', ')}`);
  if (leftFiles.length) problems.push(`the malformed upload left the file ${leftFiles.join(', ')}`);
  if (seen.corrected.http !== 201) return [...problems, `${answered('the corrected upload', seen.corrected)} instead of 201`];
  const newItems = added(seen.afterRejection.items, seen.afterCorrection.items), newFiles = added(seen.afterRejection.files, seen.afterCorrection.files);
  if (newItems.length !== 1) problems.push(`the corrected upload added ${newItems.length} items instead of 1`);
  else if (newItems[0] !== seen.corrected.id) problems.push(`the corrected upload answered item ${seen.corrected.id}, but the reader's list gained ${newItems[0]}`);
  if (newFiles.length !== 1) problems.push(`the corrected upload added ${newFiles.length} files instead of 1`);
  if (!seen.reopened) return [...problems, 'the corrected upload answered no item id'];
  if (seen.reopened.http !== 200) return [...problems, answered(`the reader's GET ${ITEMS}/${seen.corrected.id}`, seen.reopened)];
  if (seen.reopened.id !== seen.corrected.id) problems.push(`the reader opened ${show(seen.reopened.id)} instead of ${seen.corrected.id}`);
  if (seen.reopened.body !== seen.valid) problems.push(`the item text is ${show(seen.reopened.body)} instead of ${show(seen.valid)}`);
  if (!seen.reopened.file) return [...problems, 'the reopened item names no attached file'];
  if (newFiles.length === 1 && newFiles[0] !== seen.reopened.file) problems.push(`the item names the file ${seen.reopened.file}, but the reader's list gained ${newFiles[0]}`);
  if (seen.content.status !== 200) problems.push(answered(`the reader's download of ${FILES}/${seen.reopened.file}/content`, {http: seen.content.status, code: seen.content.code}));
  else if (seen.content.text !== seen.valid) problems.push(`the reader's download returned ${show(seen.content.text)} instead of ${show(seen.valid)}`);
  return problems;
}

// ---- 2. A credential in a capture reaches neither the captured original nor the item content ----

// What a text still holds of the marker, and the text with those parts masked, so that no receipt carries them.
function inspect(text, marker) {
  const middle = Math.floor(marker.length / 2);
  const parts = [marker.slice(0, middle), marker.slice(middle)];
  const leak = text.includes(marker) ? 'all' : parts.some(part => text.includes(part)) ? 'part' : 'none';
  return {leak, text: [marker, ...parts].reduce((value, part) => value.replaceAll(part, '[leaked marker]'), text)};
}

async function captureCredential(ports) {
  const marker = 'ghp_' + randomUUID().replaceAll('-', '') + '0000';
  const run = randomUUID().slice(0, 8);
  const ordinary = [`Use the blue loading desk ${run}.`, `Close gate four after delivery ${run}.`];
  const captured = await ports.call(ITEMS, {as: 'collector', method: 'POST', body: {
    client_request_id: randomUUID(), captured_at: new Date().toISOString(), title: `QA14524 loading desk ${run}`,
    source_url: `https://example.test/loading/${run}`, body: `${ordinary[0]}\n${marker}\n${ordinary[1]}`,
  }});
  const seen = {ordinary, captured: {...reply(captured), id: captured.status === 201 ? captured.body?.id ?? null : null}};
  if (!seen.captured.id) return seen;
  const reopened = await ports.call(`${ITEMS}/${seen.captured.id}`, {as: 'reader'});
  seen.reopened = reply(reopened);
  if (reopened.status !== 200) return seen;
  const {body, original_snapshot: {body: original, ...snapshot} = {}, ...rest} = reopened.body;
  return {...seen, reopened: {...seen.reopened, id: rest.id ?? null}, redactions: snapshot.redactions ?? null,
    original: inspect(original ?? '', marker), current: inspect(body ?? '', marker),
    elsewhere: inspect(JSON.stringify({...rest, original_snapshot: snapshot}), marker).leak};
}

const leaked = (what, leak) => leak === 'none' ? [] : [`${what} still contains ${leak === 'part' ? 'part of ' : ''}the credential marker`];

function verdictOfCaptureCredential(seen) {
  if (seen.captured.http !== 201) return [`${answered('collecting the text', seen.captured)} instead of 201`];
  if (!seen.reopened) return ['collecting the text answered no item id'];
  if (seen.reopened.http !== 200) return [answered(`the reader's GET ${ITEMS}/${seen.captured.id}`, seen.reopened)];
  const problems = seen.reopened.id === seen.captured.id ? [] : [`the reader opened ${show(seen.reopened.id)} instead of ${seen.captured.id}`];
  for (const [what, copy] of [['the captured original', seen.original], ['the item content', seen.current]]) {
    problems.push(...leaked(what, copy.leak));
    // An emptied copy would hide the marker too: the ordinary text around it must still be there.
    const lost = seen.ordinary.filter(line => !copy.text.includes(line));
    if (lost.length) problems.push(`${what} lost the ordinary text ${show(lost)}: ${show(copy.text)}`);
  }
  return [...problems, ...leaked('another field of the reopened item', seen.elsewhere)];
}

const steps = [correctMalformedJson, captureCredential];
const verdicts = [verdictOfCorrectMalformedJson, verdictOfCaptureCredential];

export async function exercise(index, ports) {
  return steps[index](ports);
}

export function judge(index, observation) {
  const problems = verdicts[index](observation);
  return problems.length
    ? {status: 'failed', expected: expected[index], actual: problems.join('; '), observation}
    : {status: 'passed', expected: expected[index], observation};
}
