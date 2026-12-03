import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { call, externalReceipt, finish, journey, member, setup, sha256, threads, tray, useRestartedEngine } from './common.mjs';

const { QA_BASE: base, QA_RUNTIME: runtime, QA_CLI: cli, QA_ENGINE_CONTAINER: engine } = process.env;
await setup();
const create = async (key, title) => (await call(threads, { key, method: 'POST', body: { title }, status: 201 })).conversation.id;
const links = async (key, id) => (await call(threads + '/' + id + '/attachments', { key, status: 200 })).attachments;
const download = (key, id) => call('/v1/files/' + id + '/content', { key, status: 200, binary: true });

await journey('chat-cli-starts-review-of-selected-same-category-notes', async observed => {
  const { writer, reader } = await member('cli-note-review');
  const notes = [];
  for (const [index, title] of ['Status · Nord', 'Status · Süd', 'Status · 東京'].entries()) {
    notes.push(await call('/v1/intake/items', { key: writer, method: 'POST', status: 201, body: {
      title, client_request_id: randomUUID(), captured_at: new Date().toISOString(), category: 'dispatch',
      body: 'Synthetic dispatch observation ' + index,
    } }));
  }
  const expectedIds = [notes[0].id, notes[2].id].sort();
  assert.equal(new Set(notes.map(note => note.id)).size, 3);
  const list = () => call(threads + '?owner=me', { key: reader, status: 200 });
  const before = await list();
  const from = Date.now();
  const command = spawnSync(cli, ['intake', 'review', '--items', expectedIds.join(','), '--lang', 'de', '--json'], {
    encoding: 'utf8', timeout: 40000, env: { PATH: process.env.PATH, HOME: runtime + '/cli-home',
      NO_UPDATE_CHECK: '1', NO_COLOR: '1', SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: writer, LANG: 'C.UTF-8' },
  });
  const to = Date.now();
  observed.exit = command.status;
  observed.launch_error = command.error?.code ?? null;
  if (command.status !== 0) {
    observed.stderr = String(command.stderr ?? '').split(writer).join('[redacted]').slice(0, 400);
    throw Error('The CLI did not produce a review receipt');
  }
  externalReceipt('POST', threads, 201, from, to);
  const receipt = JSON.parse(command.stdout);
  const url = new URL(receipt.conversation_url);
  const id = url.pathname.split('/').at(-1);
  const after = await list();
  observed.new_conversations = after.items.filter(c => !before.items.some(old => old.id === c.id)).map(c => c.id);
  const persisted = await call(threads + '/' + id, { key: reader, status: 200 });
  observed.receipt_path = url.pathname;
  observed.expected_ids = expectedIds;
  observed.excluded_id = notes[1].id;
  observed.receipt_ids = receipt.items.map(x => x.id).sort();
  observed.saved_ids = [...persisted.draft.session.intake_item_ids].sort();
  return url.pathname === '/cockpit/chat/' + id && observed.new_conversations.length === 1 &&
    observed.new_conversations[0] === id && JSON.stringify(observed.receipt_ids) === JSON.stringify(expectedIds) &&
    JSON.stringify(observed.saved_ids) === JSON.stringify(expectedIds) && !observed.saved_ids.includes(observed.excluded_id);
});

await journey('chat-composer-recovers-pending-file-after-engine-restart', async observed => {
  const { writer, reader } = await member('restart-tray');
  const conversation = await create(writer, 'Claim after restart');
  const emptySibling = await create(writer, 'Untouched restart control');
  const bytes = Buffer.from('Übernahme nach Neustart · 東京\n');
  const pending = await call(tray, { key: writer, method: 'POST', status: 201, body: {
    filename: 'Wartende Übergabe.txt', content_type: 'text/plain', content_base64: bytes.toString('base64'),
  } });
  const entries = async () => (await call(tray, { key: reader, status: 200 })).items.map(
    x => ({ id: x.id, file: x.file.id, expires: x.expires_at }));
  observed.before = await entries();
  assert.equal(observed.before.length, 1);
  const boot = () => execFileSync('docker', ['inspect', '--format', '{{.State.StartedAt}}', engine], { encoding: 'utf8' }).trim();
  observed.boot_before = boot();
  execFileSync('docker', ['restart', '--time', '12', engine], { timeout: 40000, stdio: 'pipe' });
  observed.boot_after = boot();
  assert.notEqual(observed.boot_after, observed.boot_before);
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (execFileSync('docker', ['inspect', '--format', '{{.State.Health.Status}}', engine], { encoding: 'utf8' }).trim() === 'healthy') break;
    await pause(500);
  }
  observed.restarted_host_port = useRestartedEngine();
  observed.restart_health = execFileSync('docker', ['inspect', '--format', '{{.State.Health.Status}}', engine], { encoding: 'utf8' }).trim();
  assert.equal(observed.restart_health, 'healthy');
  observed.after = await entries();
  const claim = await call(tray + '/claim', { key: writer, method: 'POST', body: {
    conversation_id: conversation, ids: [pending.id],
  } });
  observed.claim_status = claim.status;
  observed.destinations = [(await links(reader, conversation)).map(x => x.id), (await links(reader, emptySibling)).map(x => x.id)];
  observed.pending_after_claim = await entries();
  observed.expected_sha = sha256(bytes);
  observed.actual_sha = sha256(await download(reader, pending.file.id));
  return JSON.stringify(observed.after) === JSON.stringify(observed.before) && claim.status === 200 &&
    observed.destinations[0].length === 1 && observed.destinations[0][0] === pending.file.id &&
    observed.destinations[1].length === 0 && observed.pending_after_claim.length === 0 && observed.actual_sha === observed.expected_sha;
});

await journey('chat-member-unlinks-only-selected-same-name-attachment', async observed => {
  const { writer, reader } = await member('unlink-attachment');
  const conversation = await create(writer, 'Same-name handoff documents');
  const path = threads + '/' + conversation + '/attachments';
  const bytes = [Buffer.from('Route North · 1\n'), Buffer.from('Route South · 2\n')];
  const uploaded = [];
  for (const content of bytes) uploaded.push(await call(path, { key: writer, method: 'POST', status: 201, body: {
    filename: 'dispatch.txt', content_type: 'text/plain', content_base64: content.toString('base64'),
  } }));
  observed.before = (await links(reader, conversation)).map(x => ({ id: x.id, slug: x.slug, filename: x.filename }));
  assert.equal(observed.before.length, 2);
  assert.equal(new Set(observed.before.map(x => x.slug)).size, 2);
  const [selected, sibling] = uploaded.map(x => observed.before.find(link => link.id === x.id));
  assert.ok(selected && sibling && selected.id !== sibling.id);
  const selectedPath = path + '/' + encodeURIComponent(selected.slug);
  const mutation = await call(selectedPath, { key: writer, method: 'DELETE' });
  observed.unlink_status = mutation.status;
  observed.after = (await links(reader, conversation)).map(x => ({ id: x.id, slug: x.slug, filename: x.filename }));
  const replay = await call(selectedPath, { key: writer, method: 'DELETE' });
  observed.replay = [replay.status, replay.body?.code ?? null];
  observed.after_replay = (await links(reader, conversation)).map(x => x.id);
  observed.hashes = [sha256(await download(reader, selected.id)), sha256(await download(reader, sibling.id))];
  return mutation.status === 204 && JSON.stringify(observed.after) === JSON.stringify([sibling]) &&
    replay.status === 404 && replay.body?.code === 'not_found' &&
    JSON.stringify(observed.after_replay) === JSON.stringify([sibling.id]) &&
    JSON.stringify(observed.hashes) === JSON.stringify(bytes.map(sha256));
});
finish();
