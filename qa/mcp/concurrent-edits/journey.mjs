import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { Client } from '../../exploratory/mcp-member-task/client.mjs';
import { evaluate, observe } from './case.mjs';

const id = 'integration-connector-disjoint-concurrent-edits-survive';
const base = process.env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const report = { started: new Date().toISOString(), http: [], mcp: [], attempts: [] };
const row = { id, status: 'inconclusive', expected: 'Concurrent partial edits to name and description both persist across HTTP and MCP.' };
report.attempts.push(row);
async function api(path, key, method = 'GET', body) {
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json().catch(() => null);
  report.http.push({ method, path, status: response.status });
  return { status: response.status, result };
}
async function fixture(path, key, method, body, status = 200) {
  const reply = await api(path, key, method, body);
  assert.equal(reply.status, status, path + ': ' + JSON.stringify(reply.result));
  return reply.result;
}
try {
  const boot = await fixture('/v1/bootstrap/complete', undefined, 'POST', {
    token: process.env.QA_BOOTSTRAP_KEY, admin_email: 'connector-owner@example.test',
    tenant_name: 'Synthetic connector workspace', llm_provider: 'mock', llm_api_key: 'mock',
  });
  const issueKey = user => fixture('/v1/identity/api-keys', boot.api_key, 'POST', {
    owner_kind: 'user', owner_id: user, name: 'Synthetic connector editor', scopes: ['*', 'mcp:authoring'],
  }, 201);
  const peer = await fixture('/v1/identity/users', boot.api_key, 'POST', {
    email: 'connector-peer@example.test', display_name: 'Synthetic connector peer', role: 'admin', invite: {},
  }, 201);
  await fixture('/v1/identity/invites/redeem', undefined, 'POST', { token: peer.invite.plaintext_token });
  const keys = [(await issueKey(boot.user_id)).plaintext_key, (await issueKey(peer.id)).plaintext_key];
  const identities = await Promise.all(keys.map(key => fixture('/v1/identity/whoami', key)));
  assert.notEqual(identities[0].id, identities[1].id);
  row.identities = identities.map(user => user.id);
  const client = new Client(base, 'independent connector reader', keys[1], report.mcp);
  await client.initialize();
  await client.refresh();
  const baseline = {
    slug: 'qa-parallel', name: 'Original synthetic connector', description: 'Original description',
    driver: 'http', auth_type: 'none', environment: 'dev', base_url: 'https://supplier.example.test',
  };
  row.baseline = baseline;
  const target = await fixture('/v1/connectors', keys[0], 'POST', baseline, 201);
  const path = '/v1/connectors/' + target.id;
  const unchanged = { ...baseline };
  delete unchanged.name;
  delete unchanged.description;
  const expected = { ...unchanged, display_name: 'Revised synthetic connector', description: 'Revised synthetic description' };
  row.expected_fields = expected;
  row.actual = await observe({
    edit: (identity, body) => api(path, keys[identity], 'PATCH', body),
    http: () => api(path, keys[0]),
    mcp: () => client.call('get_connector', { id: target.id }, { includeProtocolStatus: true }),
  }, expected);
  row.status = evaluate(row.actual, expected);
} catch (error) {
  row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  row.error = String(error.message).replace(/wf_live_[\w-]+/g, '[fixture-key]').slice(0, 1000);
} finally {
  report.http.push(...report.mcp.map(call => ({ method: 'POST', path: '/mcp', status: call.http })));
  report.finished = new Date().toISOString();
  report.verdict_before_log_check = row.status;
  const evidence = JSON.stringify(report, null, 2) + '\n';
  writeFileSync(process.env.QA_RESULTS + '/attempt.json', evidence);
  writeFileSync(process.env.QA_RESULTS + '/' + id + '.json', evidence);
}
