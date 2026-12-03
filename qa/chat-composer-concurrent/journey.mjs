import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const { QA_BASE: base, QA_RESULTS: out, QA_ENGINE_CONTAINER: engine } = process.env;
const tray = '/v1/chat/composer/attachments';
const claims = tray + '/claim';
const threads = '/v1/conversations';
const started = Date.now();
const requests = [];
const expected = {
  source: 'apps/engine/src/http/reference/reference-files-results-signals.en.md:18-35',
  outcome: 'An explicit pending attachment can be consumed once. One concurrent claim succeeds; the other returns 404 not_found without linking the file. The tray is empty and the winning attachment bytes remain intact.',
};
const result = { expected, observations: {}, status: 'inconclusive' };
const save = (file, value) => writeFileSync(out + '/' + file, JSON.stringify(value, null, 2) + '\n');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function request(path, { key, method = 'GET', body, status, binary = false, execution } = {}) {
  const begin = Date.now();
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const value = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  requests.push({ method, path: path.split('?')[0], status: response.status, begin, end: Date.now(), execution });
  if (status !== undefined) assert.equal(response.status, status, method + ' ' + path);
  return status === undefined ? { status: response.status, body: value } : value;
}

async function run() {
  const boot = await request('/v1/bootstrap/complete', { method: 'POST', status: 200, body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'admin@package23.example',
    tenant_name: 'Synthetic parallel chat handoff', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const user = await request('/v1/identity/users', { key: boot.api_key, method: 'POST', status: 201, body: {
    email: 'member@package23.example', display_name: 'Handoff member', role: 'member', invite: {},
  } });
  await request('/v1/identity/invites/redeem', { method: 'POST', status: 200, body: { token: user.invite.plaintext_token } });
  async function session(name) {
    return (await request('/v1/identity/api-keys', { key: boot.api_key, method: 'POST', status: 201, body: {
      owner_kind: 'user', owner_id: user.id, name,
      expires_at: new Date(Date.now() + 30 * 60000).toISOString(),
    } })).plaintext_key;
  }
  const first = await session('First chat session');
  const second = await session('Second chat session');
  const reader = await session('Independent readback');
  assert.equal(new Set([first, second, reader]).size, 3);
  const conversation = async key => (await request(threads, { key, method: 'POST', body: {}, status: 201 })).conversation.id;
  const readLinks = async id => (await request(threads + '/' + id + '/attachments', {
    key: reader, status: 200, execution: id,
  })).attachments.map(({ id, filename }) => ({ id, filename }));
  const bytes = Buffer.from('Synthetischer Übergabevermerk – 東京\n');
  const filename = 'Übergabe – 東京.txt';
  const stage = key => request(tray, { key, method: 'POST', status: 201, body: {
    filename, content_type: 'text/plain', content_base64: bytes.toString('base64'),
  } });
  const claim = (key, id, pending) => request(claims, { key, method: 'POST', execution: id, body: {
    conversation_id: id, ids: [pending],
  } });
  const readTray = async () => (await request(tray, { key: reader, status: 200 })).items.map(x => x.id);
  const readHash = async file => digest(await request('/v1/files/' + file + '/content', {
    key: reader, status: 200, binary: true, execution: file,
  }));

  const controlA = await conversation(first);
  const controlB = await conversation(second);
  const control = await stage(first);
  assert.equal((await claim(first, controlA, control.id)).status, 200);
  const refusal = await claim(second, controlB, control.id);
  assert.deepEqual([refusal.status, refusal.body?.code], [404, 'not_found']);
  assert.deepEqual(await readLinks(controlA), [{ id: control.file.id, filename }]);
  assert.deepEqual(await readLinks(controlB), []);
  assert.deepEqual(await readTray(), []);
  assert.equal(await readHash(control.file.id), digest(bytes));
  result.observations.control = { sequentialRefusal: [refusal.status, refusal.body.code], file: control.file.id };

  for (let index = 0; index < 8; index += 1) {
    const left = await conversation(first);
    const right = await conversation(second);
    const staged = await stage(first);
    assert.deepEqual(await readTray(), [staged.id]);
    assert.deepEqual(await readLinks(left), []);
    assert.deepEqual(await readLinks(right), []);
    const [a, b] = await Promise.all([claim(first, left, staged.id), claim(second, right, staged.id)]);
    const row = {
      index, file: staged.file.id, destinations: [left, right],
      replies: [a, b].map(x => ({ status: x.status, code: x.body?.code ?? null })),
      links: [await readLinks(left), await readLinks(right)], pending: await readTray(),
      expected_sha256: digest(bytes), observed_sha256: await readHash(staged.file.id),
    };
    (result.observations.trials ??= []).push(row);
    const winner = row.replies.findIndex(x => x.status === 200);
    const passed = winner >= 0 && row.replies[1 - winner].status === 404 &&
      row.replies[1 - winner].code === 'not_found' && row.pending.length === 0 &&
      row.links[1 - winner].length === 0 && row.links[winner].length === 1 &&
      row.links[winner][0].id === row.file && row.links[winner][0].filename === filename &&
      row.observed_sha256 === row.expected_sha256;
    row.matches_contract = passed;
  }
  return result.observations.trials.every(row => row.matches_contract) ? 'passed' : 'failed';
}

function verifyEngine() {
  const end = Date.now();
  const events = execFileSync('docker', ['logs', engine], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    .split('\n').flatMap(line => {
      let row;
      try { row = JSON.parse(line); } catch { return []; }
      const ts = Date.parse(row.ts);
      return row.module === 'http' && row.action === 'request.completed' && ts >= started && ts <= end
        ? [{ ts, timestamp: row.ts, method: row.method, path: row.path, status: row.status, trace_id: row.trace_id }]
        : [];
    });
  const receipts = requests.map(request => {
    const index = events.findIndex(row => row.method === request.method && row.path === request.path &&
      row.status === request.status && row.ts >= request.begin && row.ts <= request.end && row.trace_id);
    assert.notEqual(index, -1, 'Missing unique engine event for ' + request.method + ' ' + request.path + ' ' + request.status);
    const [event] = events.splice(index, 1);
    return { ...event, execution_id: request.execution ?? event.trace_id };
  });
  writeFileSync(out + '/engine.jsonl', receipts.map(event => JSON.stringify(event)).join('\n') + '\n');
}

try {
  const provisional = await run();
  verifyEngine();
  result.status = provisional;
} catch (error) {
  result.diagnostic = String(error.message).replace(/[A-Za-z0-9_-]{48,}/g, '[redacted]').slice(0, 400);
}
save('result.json', result);
if (result.status !== 'passed') process.exitCode = 1;
