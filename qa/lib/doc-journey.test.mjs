// Unit tests for qa/lib/doc-journey.mjs (QA-15): chapter citations at the pinned commit and the
// first-deviation verdict shared by doc-chapter journeys.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { docChapter, firstDeviation, itemsOf, loopbackModel, pinnedCommit, systemAccount } from './doc-journey.mjs';

const pin = JSON.parse(readFileSync(new URL('../coverage/release-pin.json', import.meta.url))).commit;

test('cites the chapter at the pinned commit with line, section and doc_source', () => {
  assert.equal(pinnedCommit(), pin);
  const doc = docChapter('reference-desktop-rules-schedules', 'routes');
  const { source_proof, doc_source } = doc.cite(28, 'Files a report');
  const url = `https://github.com/MikeBild/subkit/blob/${pin}/apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md#L28`;
  assert.deepEqual(source_proof, { path: 'apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md',
    line: 28, url, section: 'routes', excerpt: 'Files a report' });
  assert.deepEqual(doc_source, { chapter: 'reference-desktop-rules-schedules', section: 'routes', line: 28, url });
  assert.match(docChapter('quota', 'kontingent', 'de').path, /quota\.de\.md$/);
});

test('firstDeviation returns the first differing row, compared deeply', () => {
  const rows = [{ row: 'a', expected: 1, actual: 1 }, { row: 'b', expected: [1, 2], actual: [1, 2] },
    { row: 'c', expected: { x: 1 }, actual: { x: 2 } }, { row: 'd', expected: 0, actual: 1 }];
  assert.equal(firstDeviation(rows).row, 'c');
  assert.equal(firstDeviation(rows.slice(0, 2)), null);
  assert.equal(firstDeviation([{ row: 'e', expected: null, actual: undefined }]), null);
  assert.equal(firstDeviation([{ row: 'f', expected: false, actual: null }]).row, 'f');
});

test('itemsOf reads list answers with and without an items envelope', () => {
  assert.deepEqual(itemsOf({ items: [1] }), [1]);
  assert.deepEqual(itemsOf([2]), [2]);
  assert.deepEqual(itemsOf(null), []);
});

test('systemAccount creates the account and a key owned by it', async () => {
  const calls = [];
  const journey = { ok: async (path, options) => { calls.push([path, options.body]);
    return path.endsWith('system-accounts') ? { id: 'sa-1' } : { plaintext_key: 'sk_sa' }; } };
  assert.deepEqual(await systemAccount(journey, 'sk_owner', 'Bot'), { id: 'sa-1', key: 'sk_sa' });
  assert.deepEqual(calls, [['/v1/identity/system-accounts', { name: 'Bot' }],
    ['/v1/identity/api-keys', { owner_kind: 'system_account', owner_id: 'sa-1', name: 'Bot key' }]]);
});

test('loopbackModel calls each planned tool once, only on the turn with the nonce and only when offered', async () => {
  const journal = [];
  const model = await loopbackModel([['propose_approval_rule', { quote: 'q' }]], 'qa-nonce-1', journal);
  try {
    const ask = (content, tools, key = model.key) => fetch(model.url + '/chat/completions', { method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content }], tools: tools.map(name => ({ function: { name } })) }) });
    assert.equal((await ask('qa-nonce-1', ['propose_approval_rule'], 'wrong')).status, 404);
    const other = await (await ask('unrelated turn', ['propose_approval_rule'])).json();
    assert.equal(other.choices[0].message.tool_calls, undefined);
    const missing = await (await ask('qa-nonce-1', ['load_skill'])).json();
    assert.equal(missing.choices[0].message.tool_calls, undefined);
    const called = await (await ask('qa-nonce-1', ['propose_approval_rule'])).json();
    assert.deepEqual(called.choices[0].message.tool_calls.map(c => [c.function.name, JSON.parse(c.function.arguments)]),
      [['propose_approval_rule', { quote: 'q' }]]);
    const done = await (await ask('qa-nonce-1', ['propose_approval_rule'])).json();
    assert.equal(done.choices[0].finish_reason, 'stop');
    assert.deepEqual(journal.map(j => j.tool), [null, null, 'propose_approval_rule', null]);
  } finally { await model.close(); }
});
