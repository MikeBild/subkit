import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { call, finish, journey, member, setup, sha256, threads, tray } from './common.mjs';

await setup();
const create = async key => (await call(threads, { key, method: 'POST', body: {}, status: 201 })).conversation.id;
const list = async key => (await call(tray, { key, status: 200 })).items;
const links = async (key, id) => (await call(threads + '/' + id + '/attachments', { key, status: 200 })).attachments;
const note = filename => Buffer.from('Synthetic note · ' + filename + '\n');
const stage = (key, filename) => call(tray, { key, method: 'POST', status: 201, body: {
  filename, content_type: 'text/plain', content_base64: note(filename).toString('base64'),
} });

await journey('chat-composer-claim-entire-tray-without-selection', async observed => {
  const { writer, reader } = await member('bulk-handoff');
  const destination = await create(writer);
  const sibling = await create(writer);
  assert.deepEqual(await links(reader, destination), []);
  assert.deepEqual(await links(reader, sibling), []);
  const selected = [];
  for (const filename of ['Übergabe.txt', '東京.txt', 'handoff.txt']) selected.push(await stage(writer, filename));
  assert.equal(new Set(selected.map(x => x.id)).size, 3);
  assert.deepEqual((await list(reader)).map(x => x.id).sort(), selected.map(x => x.id).sort());
  const response = await call(tray + '/claim', { key: writer, method: 'POST', body: { conversation_id: destination } });
  observed.status = response.status;
  observed.pending = (await list(reader)).map(x => x.id);
  observed.destination = (await links(reader, destination)).map(x => [x.id, x.filename]).sort();
  observed.sibling = (await links(reader, sibling)).map(x => x.id);
  const expectedLinks = selected.map(x => [x.file.id, x.file.filename]).sort();
  observed.expected_links = expectedLinks;
  observed.files = [];
  for (const entry of selected) {
    const content = await call('/v1/files/' + entry.file.id + '/content', { key: reader, status: 200, binary: true });
    observed.files.push({ id: entry.file.id, expected: sha256(note(entry.file.filename)), actual: sha256(content) });
  }
  return observed.status === 200 && observed.pending.length === 0 && observed.sibling.length === 0 &&
    JSON.stringify(observed.destination) === JSON.stringify(expectedLinks) &&
    observed.files.every(row => row.actual === row.expected);
});

await journey('chat-composer-reopen-files-in-newest-first-order', async observed => {
  const { writer, reader } = await member('tray-order');
  assert.deepEqual(await list(reader), []);
  const staged = [];
  for (const filename of ['früh.txt', 'mitte.txt', '夜.txt']) {
    staged.push(await stage(writer, filename));
    await pause(55);
  }
  const byStage = entries => entries.map(x => ({ id: x.id, staged_at: x.staged_at, filename: x.file.filename }));
  observed.writes = byStage(staged);
  assert.ok(staged.every((item, index) => !index || Date.parse(item.staged_at) > Date.parse(staged[index - 1].staged_at)));
  observed.reopened = byStage(await list(reader));
  const latest = await stage(writer, 'neu.txt');
  observed.latest_write = byStage([latest])[0];
  observed.reopened_after_new_file = byStage(await list(reader));
  const expected = byStage([...staged].reverse());
  return JSON.stringify(observed.reopened) === JSON.stringify(expected) &&
    JSON.stringify(observed.reopened_after_new_file) === JSON.stringify([observed.latest_write, ...expected]);
});
finish();
