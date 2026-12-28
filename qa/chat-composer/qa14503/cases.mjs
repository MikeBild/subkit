// QA-14503 chat composer and compaction journeys. `exercise` does I/O only through the injected ports and
// records what it saw; `judge` is the pure verdict against the catalog criterion and the documented routes
// (apps/engine/src/http/reference/reference-files-results-signals.en.md, "Files for your next chat message":
// only a person stages, a system account gets 403 person_required; the composer lists newest first; a
// waiting file keeps for 24 hours; `claim` takes {conversation_id, ids?}).
//   ports.call(path, {as, method, body, binary})  Engine HTTP as a named principal; answers {status, body}
//                                                 (`binary: true` answers the raw bytes as body)
//   ports.restart()                               restarts the Engine process (journey 2 only) and answers
//                                                 {previousPid, measurementPid}
// Principals: every journey has its own invited member with two keys, "writer" (stages, writes, claims)
// and "reader" (the independent readback). "system" is a system account key scoped to
// conversation:read/write, "owner" the workspace owner who reads the whole file inventory.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';

export const ids = [
  'chat-composer-member-can-stage-while-system-principal-cannot',
  'chat-composer-recovers-pending-file-after-engine-restart',
  'chat-composer-reopen-files-in-newest-first-order',
  'chat-member-reopen-explicit-compaction-summary',
];
export const expected = [
  'The system request gets HTTP 403 person_required and creates no file. The member request stages exactly one entry with the original bytes.',
  'A still-valid staged attachment retains its pending ID, file ID and expiry after a real restart. The member can claim it and read the exact bytes.',
  'After staging three files at different times, a fresh reader sees exactly those pending IDs in reverse staging order. A new fourth file appears first without reordering the previous three.',
  'Compacting a conversation with keep_last set to one reports a positive collapse count. A separate read of the same conversation exposes the exact returned summary and retains the latest exchange in its transcript. A new turn still persists in that conversation.',
];
// The journey whose steps span an Engine restart (journey.mjs runs it in two phases).
export const restartCase = 1;
// Principals that may read; writes come only from the writer or the system account.
export const readPrincipals = ['reader', 'owner'];

const tray = '/v1/chat/composer/attachments';
const threads = '/v1/conversations';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const reply = response => ({http: response.status, code: response.body?.code ?? null});
const upload = (filename, bytes) => ({filename, content_type: 'text/plain', content_base64: bytes.toString('base64')});
const sorted = values => [...values].sort();

// Every text a message shows: its parts, its content text and a compacted summary.
function texts(message) {
  const found = [];
  const walk = value => {
    if (typeof value === 'string') found.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') for (const key of ['text', 'summary', 'content', 'parts']) walk(value[key]);
  };
  walk(message);
  return found;
}
const says = (message, text) => texts(message).includes(text);
// The reader's transcript as [role, texts] rows, for the receipt and the verdict.
const transcript = detail => (detail?.messages ?? []).map(message => ({id: message.id ?? null, role: message.role, texts: texts(message)}));

// The latest exchange: the given user message and an assistant answer after it, both still in the transcript.
function exchange(rows, text) {
  const user = rows.findLastIndex(row => row.role === 'user' && row.texts.includes(text));
  return user >= 0 && rows.slice(user + 1).some(row => row.role === 'assistant' && row.texts.some(Boolean));
}

export function judge(index, a) {
  try {
    if (index === 0) {
      assert.equal(a.denied.http, 403, 'the system account must be refused with HTTP 403, got ' + JSON.stringify(a.denied));
      assert.equal(a.denied.code, 'person_required', 'the refusal must name person_required, got ' + JSON.stringify(a.denied));
      assert.deepEqual(a.after_denied, a.before, 'the refused request must create no file and stage nothing');
      assert.equal(a.staged.http, 201, 'the member must stage the file, got ' + JSON.stringify(a.staged));
      assert.deepEqual(a.pending, [[a.staged.id, a.staged.file]], 'the member tray must hold exactly the one staged entry');
      assert.deepEqual(a.new_files.reader, [a.staged.file], 'the member inventory must gain exactly the staged file');
      assert.deepEqual(a.new_files.owner, [a.staged.file], 'the workspace inventory must gain exactly the staged file');
      assert.equal(a.download.http, 200, 'the member must read the staged file back, got HTTP ' + a.download.http);
      assert.equal(a.download.sha256, a.expected_sha256, 'the staged file must keep the original bytes');
    } else if (index === 1) {
      assert.equal(a.staged.http, 201, 'the member must stage the file, got ' + JSON.stringify(a.staged));
      assert.deepEqual(a.before.map(entry => entry.id), [a.staged.id], 'the tray must hold exactly the staged entry before the restart');
      assert.ok(Date.parse(a.before[0].expires) > Date.parse(a.restart_requested_at), 'the staged entry must still be valid when the Engine restarts');
      assert.ok(a.restart && a.restart.previousPid !== a.restart.measurementPid, 'the Engine must run as a new process after the restart');
      assert.deepEqual(a.after, a.before, 'the pending id, file id and expiry must survive the restart');
      assert.equal(a.claim.http, 200, 'the member must claim the pending file after the restart, got ' + JSON.stringify(a.claim));
      assert.deepEqual(a.linked, [a.before[0].file], 'the chat must hold exactly the claimed file');
      assert.deepEqual(a.pending_after_claim, [], 'the tray must be empty after the claim');
      assert.equal(a.download.http, 200, 'the member must read the claimed file, got HTTP ' + a.download.http);
      assert.equal(a.download.sha256, a.expected_sha256, 'the claimed file must keep its exact bytes');
    } else if (index === 2) {
      assert.deepEqual(a.before, [], 'the member tray must start empty');
      const times = a.writes.map(entry => Date.parse(entry.staged_at));
      assert.ok(times.every((time, at) => at === 0 || time > times[at - 1]), 'the three files must be staged at different times: ' + JSON.stringify(a.writes));
      const newestFirst = a.writes.map(entry => entry.id).reverse();
      assert.deepEqual(a.reopened, newestFirst, 'a fresh reader must see exactly the three pending ids, newest first');
      assert.ok(Date.parse(a.latest.staged_at) > times.at(-1), 'the fourth file must be staged after the first three');
      assert.deepEqual(a.reopened_after_new_file, [a.latest.id, ...newestFirst], 'the fourth file must come first and the earlier three keep their order');
    } else {
      assert.ok(a.prior_exchange, 'the latest exchange must be in the transcript before the compaction');
      assert.equal(a.compaction.http, 200, 'the compaction must succeed, got ' + JSON.stringify(a.compaction));
      assert.ok(Number.isInteger(a.compaction.messages_collapsed) && a.compaction.messages_collapsed > 0, 'the compaction must report a positive collapse count, got ' + a.compaction.messages_collapsed);
      assert.ok(typeof a.compaction.summary === 'string' && a.compaction.summary.length > 0, 'the compaction must return a summary');
      assert.ok(a.reopened.some(row => row.texts.includes(a.compaction.summary)), 'a separate read must expose the exact returned summary');
      assert.ok(exchange(a.reopened, a.recent), 'a separate read must retain the latest exchange in the transcript');
      assert.equal(a.continuation.http, 200, 'a new turn must be accepted after the compaction, got ' + JSON.stringify(a.continuation));
      assert.ok(exchange(a.after_turn, a.follow_up), 'the new turn must persist in the same conversation');
      assert.ok(a.after_turn.some(row => row.texts.includes(a.compaction.summary)), 'the summary must stay in the conversation after the new turn');
    }
    return {status: 'passed', expected: expected[index], actual: a};
  } catch (error) {
    return {status: 'failed', expected: expected[index], actual: a, diagnostic: error.message};
  }
}

// The steps of every journey; journey 2 has a `before` and an `after` part around the Engine restart.
function steps({call}) {
  // A fixture step or a readback that must answer 2xx; judged requests use `call` directly.
  const ok = async (path, options = {}) => {
    const response = await call(path, options);
    if (response.status < 200 || response.status > 299) throw new Error(`${options.method ?? 'GET'} ${path.split('?')[0]} HTTP ${response.status} ${response.body?.code ?? ''} ${response.body?.message ?? ''}`.trim());
    return response.body;
  };
  const create = async title => (await ok(threads, {as: 'writer', method: 'POST', body: {title}})).conversation.id;
  const stage = (as, filename, bytes) => call(tray, {as, method: 'POST', body: upload(filename, bytes)});
  const entries = async () => (await ok(tray, {as: 'reader'})).items;
  const inventory = async as => sorted((await ok('/v1/files', {as})).items.map(file => file.id));
  const download = async file => {
    const response = await call('/v1/files/' + encodeURIComponent(file) + '/content', {as: 'reader', binary: true});
    return {http: response.status, sha256: response.status === 200 ? sha256(response.body) : null, code: response.status === 200 ? null : response.body?.code ?? null};
  };
  const detail = async chat => transcript(await ok(threads + '/' + chat, {as: 'reader'}));
  const send = (chat, message) => call(threads + '/' + chat + '/messages', {as: 'writer', method: 'POST', body: {message}});
  const sent = async (chat, message) => {
    const response = await send(chat, message);
    if (response.status !== 200) throw new Error(`POST ${threads}/{id}/messages HTTP ${response.status} ${response.body?.code ?? ''}`.trim());
  };
  return [
    async actual => {
      const bytes = Buffer.from('Synthetic dispatch manifest 42 · São Paulo · 東京\n');
      const body = ['Dispatch manifest.txt', bytes];
      actual.expected_sha256 = sha256(bytes);
      const snapshot = async () => ({reader: await inventory('reader'), owner: await inventory('owner'), pending: (await entries()).map(entry => entry.id)});
      actual.before = await snapshot();
      actual.denied = reply(await stage('system', ...body));
      actual.after_denied = await snapshot();
      const staged = await stage('writer', ...body);
      actual.staged = {...reply(staged), id: staged.body?.id ?? null, file: staged.body?.file?.id ?? null};
      if (staged.status !== 201) return;
      actual.pending = (await entries()).map(entry => [entry.id, entry.file?.id ?? null]);
      actual.after = {reader: await inventory('reader'), owner: await inventory('owner')};
      const gained = as => actual.after[as].filter(file => !actual.before[as].includes(file));
      actual.new_files = {reader: gained('reader'), owner: gained('owner')};
      actual.download = await download(actual.staged.file);
    },
    {
      async before(actual) {
        const bytes = Buffer.from('Pending handoff after restart · résumé · 東京\n');
        actual.expected_sha256 = sha256(bytes);
        actual.chat = await create('Claim after an Engine restart');
        const staged = await stage('writer', 'Pending handoff.txt', bytes);
        actual.staged = {...reply(staged), id: staged.body?.id ?? null, file: staged.body?.file?.id ?? null};
        if (staged.status !== 201) return false;
        actual.before = (await entries()).map(entry => ({id: entry.id, file: entry.file?.id ?? null, expires: entry.expires_at ?? null}));
        actual.restart_requested_at = new Date().toISOString();
        return actual.before.length === 1 && actual.before[0].id === actual.staged.id;
      },
      async after(actual) {
        actual.after = (await entries()).map(entry => ({id: entry.id, file: entry.file?.id ?? null, expires: entry.expires_at ?? null}));
        actual.claim = reply(await call(tray + '/claim', {as: 'writer', method: 'POST', body: {conversation_id: actual.chat, ids: [actual.staged.id]}}));
        actual.linked = sorted((await ok(threads + '/' + actual.chat + '/attachments', {as: 'reader'})).attachments.map(file => file.id));
        actual.pending_after_claim = (await entries()).map(entry => entry.id);
        actual.download = await download(actual.staged.file);
      },
    },
    async actual => {
      actual.before = (await entries()).map(entry => entry.id);
      actual.writes = [];
      for (const filename of ['early.txt', 'middle.txt', 'late 東京.txt']) {
        const staged = await stage('writer', filename, Buffer.from('Synthetic tray order · ' + filename + '\n'));
        if (staged.status !== 201) throw new Error('POST ' + tray + ' HTTP ' + staged.status + ' ' + (staged.body?.code ?? ''));
        actual.writes.push({id: staged.body.id, staged_at: staged.body.staged_at, filename});
        // Different staging times: the tray orders by them.
        await pause(60);
      }
      actual.reopened = (await entries()).map(entry => entry.id);
      const latest = await stage('writer', 'newest.txt', Buffer.from('Synthetic tray order · newest\n'));
      if (latest.status !== 201) throw new Error('POST ' + tray + ' HTTP ' + latest.status + ' ' + (latest.body?.code ?? ''));
      actual.latest = {id: latest.body.id, staged_at: latest.body.staged_at, filename: 'newest.txt'};
      actual.reopened_after_new_file = (await entries()).map(entry => entry.id);
    },
    async actual => {
      const chat = await create('Compact synthetic dispatch');
      actual.chat = chat;
      actual.older = 'Older note: the amber dispatch marker belongs to route 7.';
      actual.recent = 'Current note: the green delivery marker belongs to route 9.';
      await sent(chat, actual.older);
      await sent(chat, actual.recent);
      actual.prior = await detail(chat);
      actual.prior_exchange = exchange(actual.prior, actual.recent);
      const compaction = await call(threads + '/' + chat + '/compact', {as: 'writer', method: 'POST', body: {keep_last: 1}});
      actual.compaction = {...reply(compaction), summary: compaction.body?.summary ?? null, messages_collapsed: compaction.body?.messages_collapsed ?? null};
      actual.reopened = await detail(chat);
      actual.follow_up = 'Follow-up after compaction: the blue label belongs to route 3.';
      actual.continuation = reply(await send(chat, actual.follow_up));
      actual.after_turn = await detail(chat);
    },
  ];
}

const blocked = error => error.name === 'TimeoutError' || error.cause?.code === 'ECONNREFUSED';
const outcome = (index, actual, error) => ({status: blocked(error) ? 'blocked' : 'failed', expected: expected[index], actual, reason: error.message});

// Journey 2 before the restart: answers the observations so far, or a final verdict when it cannot go on.
export async function beforeRestart(ports) {
  const actual = {};
  try {
    return (await steps(ports)[restartCase].before(actual)) ? {status: 'restart', actual} : judge(restartCase, actual);
  } catch (error) {
    return outcome(restartCase, actual, error);
  }
}

// Journey 2 after the restart, from the observations `beforeRestart` answered and the restart receipt.
export async function afterRestart(actual, restart, ports) {
  try {
    actual.restart = restart;
    if (restart) await steps(ports)[restartCase].after(actual);
    return judge(restartCase, actual);
  } catch (error) {
    return outcome(restartCase, actual, error);
  }
}

export async function exercise(index, ports) {
  if (index === restartCase) {
    const first = await beforeRestart(ports);
    if (first.status !== 'restart') return first;
    let restart = null;
    try { restart = await ports.restart(); } catch (error) { first.actual.restart_error = error.message; }
    return afterRestart(first.actual, restart, ports);
  }
  const actual = {};
  try {
    await steps(ports)[index](actual);
    return judge(index, actual);
  } catch (error) {
    return outcome(index, actual, error);
  }
}
