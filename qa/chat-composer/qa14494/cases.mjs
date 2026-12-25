// QA-14494 chat composer claim journeys. `exercise` does I/O only through the injected port and records
// what it saw; `judge` is the pure verdict against the catalog criterion and the documented claim API
// (apps/engine/src/http/reference/reference-files-results-signals.en.md, "Files for your next chat
// message": without `ids` a claim takes every waiting file; an id that is no longer waiting refuses the
// whole claim with 404 and changes nothing).
//   ports.call(path, {as, method, body})   Engine HTTP as a named principal; answers {status, body}
// Principals, all keys of the same invited member (the composer tray belongs to a person): "writer"
// (stages, creates chats, claims), "rival" (the second, concurrent claimer) and "reader" (the
// independent HTTP readback).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const ids = [
  'chat-composer-claim-entire-tray-without-selection',
  'chat-composer-concurrent-claim-keeps-single-destination',
];
export const expected = [
  "A claim that omits ids links every waiting file to the chosen chat and empties the member's tray while a second untouched chat remains empty.",
  'The same waiting file is assigned to only one chat when it is claimed concurrently.',
];
// The independent readback principal of each journey.
export const readers = ['reader', 'reader'];
// Concurrent trials of journey 2; a race that wins only sometimes still shows within a few rounds.
export const trials = 5;

const tray = '/v1/chat/composer/attachments';
const threads = '/v1/conversations';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const note = filename => Buffer.from('Synthetic composer note: ' + filename + '\n');
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const byId = (left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0);

// The pure verdict of one concurrent (or sequential) claim pair over the recorded observations.
function single(row, label) {
  const statuses = row.replies.map(r => r.http);
  const winner = statuses.indexOf(200);
  assert.ok(winner >= 0, label + ': one claim must take the waiting file, got ' + JSON.stringify(row.replies));
  const loser = 1 - winner;
  assert.equal(statuses[loser], 404, label + ': the other claim must be refused with 404, got ' + JSON.stringify(row.replies));
  assert.deepEqual(row.links[winner], [[row.file, row.filename]], label + ': the winning chat must hold exactly the claimed file');
  assert.deepEqual(row.links[loser], [], label + ': the losing chat must hold no file');
  assert.deepEqual(row.pending, [], label + ': the tray must be empty after the claims');
  assert.equal(row.observed_sha256, row.expected_sha256, label + ': the claimed file must keep its bytes');
}

const holds = row => {
  try { single(row, ''); return true; } catch { return false; }
};

export function judge(index, a) {
  try {
    if (index === 0) {
      assert.deepEqual(a.before, {pending: [], destination: [], sibling: []}, 'the tray and both chats must start empty');
      assert.deepEqual(a.waiting, [...a.staged].sort(), 'the reader must see exactly the three staged files waiting');
      assert.equal(a.claim.http, 200, 'the claim without ids must succeed');
      assert.deepEqual(a.pending, [], "the member's tray must be empty after the claim");
      assert.deepEqual(a.destination, a.expected_links, 'the chosen chat must hold every waiting file with its name');
      assert.deepEqual(a.sibling, [], 'the untouched chat must hold no file');
      for (const file of a.files) assert.equal(file.actual, file.expected, 'file ' + file.id + ' must keep its bytes');
    } else {
      single(a.control, 'sequential control');
      for (const row of a.trials) single(row, 'concurrent trial ' + row.index);
      assert.equal(a.trials.length, trials, 'every concurrent trial must run');
    }
    return {status: 'passed', expected: expected[index], actual: a};
  } catch (error) {
    return {status: 'failed', expected: expected[index], actual: a, diagnostic: error.message};
  }
}

export async function exercise(index, {call}) {
  const actual = {};
  const as = readers[index];
  // A fixture step or a readback that must answer 2xx; judged claims use `call` directly.
  const ok = async (path, options = {}) => {
    const response = await call(path, options);
    if (response.status < 200 || response.status > 299) throw new Error(`${options.method ?? 'GET'} ${path.split('?')[0]} HTTP ${response.status} ${response.body?.code ?? ''} ${response.body?.message ?? ''}`.trim());
    return response.body;
  };
  const create = async who => (await ok(threads, {as: who, method: 'POST', body: {}})).conversation.id;
  const stage = filename => ok(tray, {as: 'writer', method: 'POST', body: {
    filename, content_type: 'text/plain', content_base64: note(filename).toString('base64'),
  }});
  const waiting = async () => (await ok(tray, {as})).items.map(item => item.id).sort();
  // The reader's attachment listing of a chat; the listed digest of each file is the byte readback
  // (a key-based download of the content itself waits for the workspace Egress rule, which asks by default).
  const digests = new Map();
  const links = async chat => (await ok(threads + '/' + chat + '/attachments', {as})).attachments
    .map(file => (digests.set(file.id, file.sha256 ?? null), [file.id, file.filename])).sort(byId);
  const bytes = file => digests.get(file) ?? null;
  const claim = (who, chat, selection) => call(tray + '/claim', {as: who, method: 'POST', body: {
    conversation_id: chat, ...(selection && {ids: selection}),
  }});
  // One claim pair of the same waiting file into two fresh chats, read back by the reader.
  const pair = async (label, concurrent) => {
    const chats = [await create('writer'), await create('rival')];
    const filename = 'handoff ' + label + ' · 東京.txt';
    const staged = await stage(filename);
    const row = {file: staged.file.id, filename, destinations: chats};
    row.waiting = await waiting();
    assert.deepEqual(row.waiting, [staged.id], label + ': the staged file must be the only waiting file');
    const first = () => claim('writer', chats[0], [staged.id]);
    const second = () => claim('rival', chats[1], [staged.id]);
    const responses = concurrent ? await Promise.all([first(), second()]) : [await first(), await second()];
    row.replies = responses.map(reply);
    row.links = [await links(chats[0]), await links(chats[1])];
    row.pending = await waiting();
    row.expected_sha256 = sha256(note(filename));
    row.observed_sha256 = bytes(staged.file.id);
    return row;
  };
  try {
    if (index === 0) {
      const destination = await create('writer'), sibling = await create('writer');
      actual.before = {pending: await waiting(), destination: await links(destination), sibling: await links(sibling)};
      const names = ['handoff.txt', '東京 notes.txt', 'São Paulo résumé.txt'];
      const staged = [];
      for (const filename of names) staged.push(await stage(filename));
      actual.staged = staged.map(entry => entry.id);
      actual.waiting = await waiting();
      actual.claim = reply(await claim('writer', destination));
      actual.pending = await waiting();
      actual.destination = await links(destination);
      actual.sibling = await links(sibling);
      actual.expected_links = staged.map((entry, at) => [entry.file.id, names[at]]).sort(byId);
      actual.files = [];
      for (const [at, entry] of staged.entries())
        actual.files.push({id: entry.file.id, expected: sha256(note(names[at])), actual: bytes(entry.file.id)});
    } else {
      actual.control = await pair('control', false);
      actual.trials = [];
      // A violated pair leaves state behind that would mask the next one, so the first violation ends the run.
      for (let round = 0; round < trials && holds(actual.control); round += 1) {
        const row = {index: round, ...await pair('trial ' + round, true)};
        actual.trials.push(row);
        if (!holds(row)) break;
      }
    }
    return judge(index, actual);
  } catch (error) {
    const blocked = error.name === 'TimeoutError' || error.cause?.code === 'ECONNREFUSED';
    return {status: blocked ? 'blocked' : 'failed', expected: expected[index], actual, reason: error.message};
  }
}
