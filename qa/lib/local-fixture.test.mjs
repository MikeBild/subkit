import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MCP_TOOLS, mcpAnswer, mcpModeOf, modeOf, presentedSignIn, signInDecision, startLocalFixture } from './local-fixture.mjs';

const token = 'synthetic-token';

test('modeOf reads the sign-in path segment', () => {
  assert.equal(modeOf('/none'), 'none');
  assert.equal(modeOf('/bearer/'), 'bearer');
  assert.equal(modeOf('/header/x?y=1'), 'header');
  assert.equal(modeOf('/'), null);
  assert.equal(modeOf('/admin'), null);
});

test('presentedSignIn names the credential kind, never the value', () => {
  assert.equal(presentedSignIn({}), 'none');
  assert.equal(presentedSignIn({ authorization: 'Bearer abc' }), 'bearer');
  assert.equal(presentedSignIn({ authorization: 'Basic abc' }), 'none');
  assert.equal(presentedSignIn({ 'x-api-key': 'abc' }), 'header');
  assert.equal(presentedSignIn({ authorization: 'Bearer a', 'x-api-key': 'b' }), 'bearer+header');
});

test('signInDecision accepts only the matching credential', () => {
  assert.equal(signInDecision('none', {}, { token }).accepted, true);
  assert.equal(signInDecision('bearer', {}, { token }).accepted, false);
  assert.equal(signInDecision('bearer', { authorization: 'Bearer ' + token }, { token }).accepted, true);
  assert.equal(signInDecision('bearer', { authorization: 'Bearer wrong' }, { token }).accepted, false);
  assert.equal(signInDecision('bearer', { 'x-api-key': token }, { token }).accepted, false);
  assert.equal(signInDecision('header', { 'x-api-key': token }, { token }).accepted, true);
  assert.equal(signInDecision('header', { authorization: 'Bearer ' + token }, { token }).accepted, false);
  assert.equal(signInDecision('header', { 'x-token': token }, { token, headerName: 'X-Token' }).accepted, true);
  assert.equal(signInDecision('other', { authorization: 'Bearer ' + token }, { token }).accepted, false);
});

test('the fixture logs each request with host, mode, presented sign-in and status', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'qa-fixture-')), 'requests.jsonl');
  const fixture = await startLocalFixture({ hosts: ['127.0.0.1'], port: 0, log, token });
  try {
    // port 0 picks a free port per server; read it back from the listening socket.
    const { port } = fixture.servers[0].address();
    const ok = await fetch(`http://127.0.0.1:${port}/bearer`, { headers: { authorization: 'Bearer ' + token } });
    const refused = await fetch(`http://127.0.0.1:${port}/bearer`);
    const unknown = await fetch(`http://127.0.0.1:${port}/nothing`);
    assert.deepEqual([ok.status, refused.status, unknown.status], [200, 401, 404]);
    const lines = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(lines.map(l => [l.host, l.mode, l.presented, l.status]), [
      [`127.0.0.1:${port}`, 'bearer', 'bearer', 200],
      [`127.0.0.1:${port}`, 'bearer', 'none', 401],
      [`127.0.0.1:${port}`, null, 'none', 404],
    ]);
    assert.ok(!readFileSync(log, 'utf8').includes(token), 'the log never holds the token');
  } finally {
    await fixture.close();
  }
});

test('mcpModeOf reads the sign-in of a /mcp/<mode> path', () => {
  assert.equal(mcpModeOf('/mcp/header'), 'header');
  assert.equal(mcpModeOf('/mcp/none?x=1'), 'none');
  assert.equal(mcpModeOf('/mcp'), null);
  assert.equal(mcpModeOf('/header'), null);
  assert.equal(mcpModeOf('/mcp/admin'), null);
});

test('mcpAnswer speaks the streamable-HTTP JSON-RPC subset: initialize, notifications, tools/list', () => {
  const init = mcpAnswer({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.status, 200);
  assert.equal(init.body.id, 1);
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.body.result.capabilities, { tools: {} });
  assert.equal(init.body.result.serverInfo.name, 'qa-local-mcp');
  assert.deepEqual(mcpAnswer({ jsonrpc: '2.0', method: 'notifications/initialized' }), { status: 202, body: null });
  const list = mcpAnswer({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.deepEqual(list.body.result.tools.map(t => t.name), MCP_TOOLS.map(t => t.name));
  assert.equal(mcpAnswer({ jsonrpc: '2.0', id: 3, method: 'ping' }).body.result.constructor, Object);
  assert.equal(mcpAnswer({ jsonrpc: '2.0', id: 4, method: 'resources/list' }).body.error.code, -32601);
  assert.equal(mcpAnswer('nonsense').status, 400);
  assert.equal(mcpAnswer([{ jsonrpc: '2.0', id: 5, method: 'ping' }]).status, 400);
});

test('the MCP endpoint accepts only the matching credential and logs the JSON-RPC method', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'qa-fixture-')), 'requests.jsonl');
  const fixture = await startLocalFixture({ hosts: ['127.0.0.1'], port: 0, log, token });
  try {
    const { port } = fixture.servers[0].address();
    const rpc = (headers, body) => fetch(`http://127.0.0.1:${port}/mcp/header`, { method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) });
    const listed = await rpc({ 'x-api-key': token }, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(listed.status, 200);
    assert.equal((await listed.json()).result.tools[0].name, MCP_TOOLS[0].name);
    const refused = await rpc({ authorization: 'Bearer ' + token }, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.equal(refused.status, 401);
    const stream = await fetch(`http://127.0.0.1:${port}/mcp/header`, { headers: { 'x-api-key': token, accept: 'text/event-stream' } });
    assert.equal(stream.status, 405);
    const lines = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(lines.map(l => [l.kind, l.mode, l.presented, l.rpc, l.status]), [
      ['mcp', 'header', 'header', 'tools/list', 200],
      ['mcp', 'header', 'bearer', 'tools/list', 401],
      ['mcp', 'header', 'header', null, 405],
    ]);
    assert.ok(!readFileSync(log, 'utf8').includes(token), 'the log never holds the token');
  } finally {
    await fixture.close();
  }
});

test('oauth mode accepts only a valid access token from the local authorization server', () => {
  const accessOf = authorization => authorization === 'Bearer good' ? { valid: true, serial: 3 }
    : authorization === 'Bearer old' ? { valid: false, serial: 2 } : { valid: false, serial: null };
  assert.deepEqual(signInDecision('oauth', { authorization: 'Bearer good' }, { token, accessOf }), { accepted: true, presented: 'bearer', serial: 3 });
  assert.deepEqual(signInDecision('oauth', { authorization: 'Bearer old' }, { token, accessOf }), { accepted: false, presented: 'bearer', serial: 2 });
  assert.equal(signInDecision('oauth', { authorization: 'Bearer ' + token }, { token, accessOf }).accepted, false);
  assert.equal(signInDecision('oauth', { authorization: 'Bearer good' }, { token }).accepted, false, 'no authorization server, no access');
  assert.equal(mcpModeOf('/mcp/oauth'), 'oauth');
});

test('an MCP server in oauth mode names its authorization server (401 + protected-resource metadata)', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'qa-fixture-')), 'requests.jsonl');
  const oauth = { issuer: 'http://localhost:9', accessOf: a => ({ valid: a === 'Bearer good', serial: a === 'Bearer good' ? 1 : null }) };
  const fixture = await startLocalFixture({ hosts: ['127.0.0.1'], port: 0, log, token, oauth });
  try {
    const { port } = fixture.servers[0].address();
    const call = authorization => fetch(`http://127.0.0.1:${port}/mcp/oauth`, { method: 'POST',
      headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    const refused = await call();
    assert.equal(refused.status, 401);
    const challenge = refused.headers.get('www-authenticate');
    assert.equal(challenge, `Bearer resource_metadata="http://127.0.0.1:${port}/.well-known/oauth-protected-resource/mcp/oauth"`);
    const meta = await (await fetch(`http://127.0.0.1:${port}/.well-known/oauth-protected-resource/mcp/oauth`)).json();
    assert.deepEqual(meta, { resource: `http://127.0.0.1:${port}/mcp/oauth`, authorization_servers: ['http://localhost:9'], bearer_methods_supported: ['header'] });
    assert.equal((await call('Bearer good')).status, 200);
    const lines = readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.deepEqual(lines.map(l => [l.kind, l.mode, l.presented, l.serial, l.status]), [
      ['mcp', 'oauth', 'none', null, 401], ['mcp-metadata', 'oauth', 'none', null, 200], ['mcp', 'oauth', 'bearer', 1, 200]]);
  } finally {
    await fixture.close();
  }
});
