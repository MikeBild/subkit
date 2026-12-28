// QA-14504 chat attachment unlink journey. `exercise` does I/O only through the injected port and records
// what it saw; `judge` is the pure verdict against the catalog criterion and the documented conversation
// attachment routes (OpenAPI of /v1/conversations/{id}/attachments, rest-api.md): POST links a new file
// and answers 201 with its slug; GET lists the chat's links; DELETE …/attachments/{slug} answers 204 and
// 404 not_found when the slug is not linked; GET /v1/files/{id}/content returns the stored bytes.
//   ports.call(path, {as, method, body, binary})   Engine HTTP as a named principal; answers {status, body}
//                                                  (`binary: true` answers the raw bytes as body)
// Principals, both keys of the same invited member: "writer" (creates the chats, uploads, unlinks) and
// "reader" (the independent HTTP readback of the links and the stored bytes).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const ids = [
  'chat-member-unlinks-only-selected-same-name-attachment',
];
export const expected = [
  'Unlinking the selected attachment slug removes exactly that relationship. Its stored file remains readable, and the same-name sibling retains its separate link and bytes.',
];
// The independent readback principal of each journey.
export const readers = ['reader'];

const threads = '/v1/conversations';
const filename = 'dispatch.txt';
// Two different bodies behind the same file name.
const bodies = [Buffer.from('Route North · 1 · São Paulo\n'), Buffer.from('Route South · 2 · 東京\n')];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const link = row => ({id: row.id, slug: row.slug, filename: row.filename});
const reply = response => ({http: response.status, code: response.body?.code ?? null});

export function judge(index, a) {
  try {
    assert.equal(a.before.length, 2, 'the reader must see both uploaded links before the unlink');
    assert.deepEqual(a.before.map(row => row.filename), [filename, filename], 'both links must keep the same file name');
    assert.deepEqual(a.before.map(row => row.id).sort(), [...a.uploaded].sort(), 'the reader must see exactly the two uploaded files');
    assert.notEqual(a.selected.slug, a.sibling.slug, 'the same-name links must have separate slugs');
    assert.deepEqual(a.control_before, [], 'the control chat must start empty');
    assert.equal(a.unlink.http, 204, 'unlinking the selected slug must answer 204');
    assert.deepEqual(a.after, [a.sibling], 'after the unlink the chat must list exactly the sibling with its id, slug and name');
    assert.deepEqual(a.replay, {http: 404, code: 'not_found'}, 'repeating the unlink of the removed slug must answer 404 not_found');
    assert.deepEqual(a.after_replay, [a.sibling], 'the repeated unlink must leave the sibling linked');
    assert.deepEqual(a.control_after, [], 'the control chat must stay empty');
    for (const file of a.files) {
      assert.equal(file.http, 200, 'the stored file ' + file.role + ' must stay readable, got HTTP ' + file.http + ' ' + (file.code ?? ''));
      assert.equal(file.actual, file.expected, 'the stored file ' + file.role + ' must keep its bytes');
    }
    assert.deepEqual(a.files.map(file => file.role), ['selected', 'sibling'], 'both stored files must be read back');
    return {status: 'passed', expected: expected[index], actual: a};
  } catch (error) {
    return {status: 'failed', expected: expected[index], actual: a, diagnostic: error.message};
  }
}

export async function exercise(index, {call}) {
  const actual = {};
  const as = readers[index];
  // A fixture step or a readback that must answer 2xx; the judged unlinks and downloads use `call` directly.
  const ok = async (path, options = {}) => {
    const response = await call(path, options);
    if (response.status < 200 || response.status > 299) throw new Error(`${options.method ?? 'GET'} ${path.split('?')[0]} HTTP ${response.status} ${response.body?.code ?? ''} ${response.body?.message ?? ''}`.trim());
    return response.body;
  };
  const create = async title => (await ok(threads, {as: 'writer', method: 'POST', body: {title}})).conversation.id;
  const links = async chat => (await ok(threads + '/' + chat + '/attachments', {as})).attachments.map(link);
  const download = async (role, id, bytes) => {
    const response = await call('/v1/files/' + encodeURIComponent(id) + '/content', {as, binary: true});
    const body = Buffer.isBuffer(response.body) ? response.body : null;
    return {role, id, http: response.status, code: body ? null : response.body?.code ?? null,
      expected: sha256(bytes), actual: body ? sha256(body) : null};
  };
  try {
    const chat = await create('Same-name handoff documents');
    const control = await create('Untouched attachment control');
    actual.control_before = await links(control);
    const uploaded = [];
    for (const bytes of bodies) uploaded.push(await ok(threads + '/' + chat + '/attachments', {as: 'writer', method: 'POST', body: {
      filename, content_type: 'text/plain', content_base64: bytes.toString('base64'),
    }}));
    actual.uploaded = uploaded.map(row => row.id);
    actual.before = await links(chat);
    // The reader's own view of each upload decides the slug that is unlinked and the sibling that must stay.
    const [selected, sibling] = uploaded.map(row => actual.before.find(listed => listed.id === row.id));
    if (!selected || !sibling) return judge(index, {...actual, selected: selected ?? null, sibling: sibling ?? null, after: [], replay: {}, after_replay: [], control_after: [], files: []});
    actual.selected = selected;
    actual.sibling = sibling;
    const target = threads + '/' + chat + '/attachments/' + encodeURIComponent(selected.slug);
    actual.unlink = reply(await call(target, {as: 'writer', method: 'DELETE'}));
    actual.after = await links(chat);
    actual.replay = reply(await call(target, {as: 'writer', method: 'DELETE'}));
    actual.after_replay = await links(chat);
    actual.control_after = await links(control);
    actual.files = [await download('selected', selected.id, bodies[0]), await download('sibling', sibling.id, bodies[1])];
    return judge(index, actual);
  } catch (error) {
    const blocked = error.name === 'TimeoutError' || error.cause?.code === 'ECONNREFUSED';
    return {status: blocked ? 'blocked' : 'failed', expected: expected[index], actual, reason: error.message};
  }
}
