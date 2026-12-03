import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { knowledgeSurfacesAndRecovery } from './surfaces-and-recovery.mjs';
import { knowledgeScopeAndDocuments } from './scope-and-documents.mjs';
import { writeEngineRequestProof } from '../exploratory/engine-request-proof.mjs';

const { QA_BASE: base, QA_RUNTIME: runtime, QA_SEARCH_RESERVATION: reservationFile,
  QA_TASK_CLI: binary, QA_SIGNED_ENGINE_SHA: engineSha } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const reservation = JSON.parse(readFileSync(reservationFile));
const sources = '/v1/knowledge-sources';
const evidence = runtime + '/evidence';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const files = ['../task-budget/run.sh', './journey.mjs', '../exploratory/engine-request-proof.mjs', './scope-and-documents.mjs', './surfaces-and-recovery.mjs'];
const qaCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(new URL('.', import.meta.url)) }).toString().trim();
const start = Date.now() - 1;
const report = { release: reservation.release, qaCommit, engineSha, cliSha: sha(readFileSync(binary)),
  harness: Object.fromEntries(files.map(file => [file, sha(readFileSync(new URL(file, import.meta.url)))])),
  start: new Date(start).toISOString(), cases: [] };
const receipts = [];
const traces = new Map();
let active, admin, member, editor;

function record(method, path, status) {
  const route = path.split('?')[0];
  const key = JSON.stringify([method, route, status]);
  const entry = traces.get(key) ?? { method, path: route, status, count: 0 };
  entry.count++;
  traces.set(key, entry);
}

async function request(method, path, { key = admin, body, setup = false } = {}) {
  const response = await fetch(base + path, {
    method, headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  record(method, path, response.status);
  receipts.push({ goal: active?.id, surface: 'HTTP', method, path, status: response.status,
    traceHeader: response.headers.get('x-trace-id'),
    ...(setup ? { code: data.code } : { request: body, response: data }) });
  return { status: response.status, data };
}

async function person(name, role) {
  const invitation = await request('POST', '/v1/identity/users', {
    setup: true, body: { email: name + '@qa.example.test', display_name: name, role, invite: {} },
  });
  assert.equal(invitation.status, 201);
  const login = await request('POST', '/v1/identity/invites/redeem', {
    key: null, setup: true, body: { token: invitation.data.invite.plaintext_token },
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user_id, invitation.data.id);
  assert.ok(login.data.api_key && login.data.api_key !== admin);
  return login.data.api_key;
}

async function create(name, content, tag) {
  const reply = await request('POST', sources + '/inline', { body: { name, content, tags: [tag] } });
  assert.equal(reply.status, 201);
  return reply.data.id;
}

function search(query, tag, limit, key = member) {
  const params = new URLSearchParams({ q: query, tags: tag });
  if (limit !== undefined) params.set('limit', String(limit));
  return request('GET', sources + '/search?' + params, { key });
}

function cliSearch(query, tag) {
  const home = runtime + '/cli-' + randomUUID();
  mkdirSync(home, { mode: 0o700 });
  const invocation = spawnSync(binary, ['knowledge-sources', 'search', query, '--tags', tag, '--json'], {
    env: { PATH: process.env.PATH, HOME: home, SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: member,
      NO_UPDATE_CHECK: '1', NO_COLOR: '1' }, encoding: 'utf8', timeout: 30000,
  });
  receipts.push({ goal: active.id, surface: 'CLI', query, tag, exit: invocation.status, stdout: invocation.stdout });
  assert.equal(invocation.status, 0);
  record('GET', sources + '/search', 200);
  return JSON.parse(invocation.stdout);
}

async function run(id, action) {
  if (!(id in reservation.goals)) return;
  active = { id, expected: reservation.goals[id], contract: reservation.basis };
  assert.ok(active.expected);
  report.cases.push(active);
  try {
    await action();
    active.status = 'passed';
  } catch (error) {
    active.status = error.code === 'ERR_ASSERTION' ? 'failed' : 'inconclusive';
    active.diagnostic = error.message;
  }
}

try {
  const bootstrap = await request('POST', '/v1/bootstrap/complete', { key: null, setup: true, body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'curator@qa.example.test',
    tenant_name: 'Synthetic source research', llm_provider: 'mock', llm_api_key: 'synthetic-offline',
  } });
  assert.equal(bootstrap.status, 200);
  admin = bootstrap.data.api_key;
  member = await person('reader', 'member');
  editor = await person('editor', 'admin');

  await run('knowledge-reader-searches-localized-markdown-across-cli-and-http', async () => {
    const tag = 'localization';
    const german = await create('Synthetic German handbook', 'Für die Übergabe gilt der Prüfcode Übergrößenmaß.', tag);
    const japanese = await create('Synthetic Japanese handbook', '受付手順：風鈴受付台帳を確認。', tag);
    const unrelated = await create('Synthetic sibling', 'Read the blue clipboard for shipping.', tag);
    const control = await search('clipboard', tag);
    assert.equal(control.status, 200);
    assert.deepEqual(control.data.hits.map(hit => hit.knowledge_source_id), [unrelated]);
    for (const [query, id] of [['Übergrößenmaß', german], ['風鈴受付台帳', japanese]]) {
      const http = await search(query, tag);
      const cli = cliSearch(query, tag);
      assert.equal(http.status, 200);
      for (const hits of [http.data.hits, cli]) {
        assert.deepEqual(hits.map(hit => hit.knowledge_source_id), [id], query);
        assert.ok(hits[0].snippet.includes(query), query);
      }
    }
  });

  await run('knowledge-editors-preserve-winning-markdown-on-stale-save', async () => {
    const tag = 'editorial';
    const id = await create('Synthetic editorial handbook', 'initialdispatchcode', tag);
    const route = sources + '/' + id + '/content';
    const snapshots = await Promise.all([request('GET', route), request('GET', route, { key: editor })]);
    assert.deepEqual(snapshots.map(reply => reply.status), [200, 200]);
    assert.deepEqual(snapshots[0].data, snapshots[1].data);
    const { version, documents } = snapshots[0].data;
    assert.equal(documents[0].content, 'initialdispatchcode');
    const contents = ['cedardispatchcode', 'mapledispatchcode'];
    const writes = await Promise.all(contents.map((content, index) => request('PUT', route, {
      key: index === 0 ? admin : editor,
      body: { expected_version: version, path: documents[0].path, content },
    })));
    const current = await request('GET', route, { key: member });
    assert.deepEqual(writes.map(write => write.status).sort(), [200, 409]);
    const winner = writes.findIndex(write => write.status === 200);
    const stale = writes[1 - winner].data;
    assert.equal(stale.code, 'conflict');
    assert.equal(stale.details.expected_version, version);
    assert.equal(current.status, 200);
    assert.equal(current.data.version, stale.details.current_version);
    assert.notEqual(current.data.version, version);
    assert.deepEqual(current.data.documents, [{ path: documents[0].path, content: contents[winner] }]);
  });

  await run('knowledge-reader-pages-search-at-fifty-hit-boundary', async () => {
    const tag = 'capacity';
    const token = 'capacityquartzmark';
    const fixture = await request('POST', sources + '/bundle', { body: {
      name: 'Synthetic capacity handbook', tags: [tag],
      files: Array.from({ length: 51 }, (_, index) => ({
        path: 'page-' + index + '.md', content: '# Example ' + index + '\n\n' + token,
      })),
    } });
    assert.equal(fixture.status, 200);
    const unrelated = await create('Synthetic capacity sibling', 'Sibling clipboard sentinel', tag);
    const sibling = await search('clipboard', tag);
    assert.equal(sibling.status, 200);
    assert.deepEqual(sibling.data.hits.map(hit => hit.knowledge_source_id), [unrelated]);
    const before = await search(token, tag);
    const maximum = await search(token, tag, 50);
    const rejected = await search(token, tag, 51);
    const after = await search(token, tag, undefined, editor);
    assert.equal(maximum.status, 200);
    assert.equal(maximum.data.hits.length, 50);
    assert.equal(new Set(maximum.data.hits.map(hit => hit.path)).size, 50);
    assert.ok(maximum.data.hits.every(hit => hit.knowledge_source_id !== unrelated && hit.snippet.includes(token)));
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.code, 'bad_request');
    assert.ok(rejected.data.details.fieldErrors.limit.length > 0);
    assert.equal(before.status, 200);
    assert.equal(after.status, 200);
    assert.equal(before.data.hits.length, 10);
    assert.deepEqual(after.data.hits, before.data.hits);
    // The REST reference promises a trace identifier in validation error envelopes.
    active.errorContract = 'https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/knowledge/seeds/rest-api.md#L66-L81';
    assert.match(rejected.data.trace_id ?? '', /^[a-f0-9]{32}$/, 'Validation error body must carry its correlation trace ID');
  });
  await knowledgeScopeAndDocuments({ run, request, sources, member, editor });
  await knowledgeSurfacesAndRecovery({ run, request, sources, admin, member, editor, base, runtime,
    evidence, record, observe: observation => receipts.push({ goal: active.id, ...observation }) });
} catch (error) {
  report.setupError = error.message;
} finally {
  try {
    writeEngineRequestProof(evidence, start, [...traces.values()]);
  } catch (error) {
    report.proofError = error.message;
  }
  report.finished = new Date().toISOString();
  writeFileSync(evidence + '/observations.json', JSON.stringify(receipts, null, 2) + '\n');
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  if (report.setupError || report.proofError || report.cases.some(item => item.status !== 'passed')) process.exitCode = 1;
}
