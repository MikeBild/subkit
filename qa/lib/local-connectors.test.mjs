import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsFor, originFor, sourceUrl, startLoopbackService } from './local-connectors.mjs';

test('originFor brackets IPv6 and keeps names and IPv4 as they are', () => {
  assert.equal(originFor('::1', 8080), 'http://[::1]:8080');
  assert.equal(originFor('127.0.0.2', 81), 'http://127.0.0.2:81');
  assert.equal(originFor('localhost', 9), 'http://localhost:9');
});

test('sourceUrl points at the chapter at the pinned commit, never a tag', () => {
  const url = sourceUrl(114);
  assert.match(url, /^https:\/\/github\.com\/MikeBild\/subkit\/blob\/[0-9a-f]{40}\/apps\/engine\/src\/http\/reference\/local-servers\.en\.md#L114$/);
});

for (const host of ['127.0.0.1', '127.0.0.2', '::1']) {
  test(`a loopback service on ${host} logs each request it really received`, async () => {
    const service = await startLoopbackService(host);
    try {
      const reply = await fetch(service.origin + '/qa/m1/call?x=1', { headers: { connection: 'close' } });
      assert.equal(reply.status, 200);
      assert.deepEqual(await reply.json(), { ok: true, service: host });
      assert.equal(service.requests.length, 1);
      assert.equal(service.requests[0].listen, host);
      assert.equal(service.requests[0].method, 'GET');
      assert.equal(service.requests[0].path, '/qa/m1/call');
    } finally {
      await service.close();
    }
  });
}

test('hitsFor counts only the requests that carry the run marker', () => {
  const requests = [{ path: '/qa/m1/probe' }, { path: '/qa/m2/call' }, { path: '/' }, { path: '/qa/m1/call' }];
  assert.deepEqual(hitsFor(requests, 'm1').map(r => r.path), ['/qa/m1/probe', '/qa/m1/call']);
  assert.deepEqual(hitsFor(requests, 'm3'), []);
});

test('a loopback service with its own handler logs the body and answers with the handler result', async () => {
  const service = await startLoopbackService('127.0.0.1', (request, body) =>
    ({ status: 201, json: { echoed: body.query }, headers: { 'mcp-session-id': 's1' } }));
  try {
    const reply = await fetch(service.origin + '/qa/m2/graphql', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ query: '{ qa }' }) });
    assert.equal(reply.status, 201);
    assert.equal(reply.headers.get('mcp-session-id'), 's1');
    assert.deepEqual(await reply.json(), { echoed: '{ qa }' });
    assert.deepEqual(service.requests[0].body, { query: '{ qa }' });
  } finally {
    await service.close();
  }
});

test('a handler without a JSON answer gets an empty body with its status', async () => {
  const service = await startLoopbackService('127.0.0.1', () => ({ status: 202 }));
  try {
    const reply = await fetch(service.origin + '/x', { method: 'POST', body: '{}', headers: { connection: 'close' } });
    assert.equal(reply.status, 202);
    assert.equal(await reply.text(), '');
  } finally {
    await service.close();
  }
});

test('the MCP fixture answers initialize, tools/list and notifications like a streamable HTTP server', async () => {
  const { mcpHandler, MCP_TOOL } = await import('./local-connectors.mjs');
  const service = await startLoopbackService('127.0.0.1', mcpHandler());
  const rpc = body => fetch(service.origin + '/qa/m3/mcp', { method: 'POST', headers: { 'content-type': 'application/json',
    accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify(body) });
  try {
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
    assert.equal((await init.json()).result.serverInfo.name, 'qa-local-mcp');
    assert.equal((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    assert.deepEqual((await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json()).result.tools, [MCP_TOOL]);
    const unknown = await (await rpc({ jsonrpc: '2.0', id: 3, method: 'resources/list' })).json();
    assert.equal(unknown.error.code, -32601);
    assert.deepEqual(service.requests.map(r => r.body.method), ['initialize', 'notifications/initialized', 'tools/list', 'resources/list']);
  } finally {
    await service.close();
  }
});

test('the GraphQL fixture answers POST queries with the service address and refuses GET', async () => {
  const { graphqlHandler } = await import('./local-connectors.mjs');
  const service = await startLoopbackService('::1', graphqlHandler('::1'));
  try {
    const reply = await fetch(service.origin + '/g', { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close' },
      body: JSON.stringify({ query: '{ qa { service } }' }) });
    assert.deepEqual((await reply.json()).data.qa, { service: '::1', query: '{ qa { service } }' });
    assert.equal((await fetch(service.origin + '/g', { headers: { connection: 'close' } })).status, 405);
  } finally {
    await service.close();
  }
});

test('a TLS loopback service is trusted with its own CA and refused without it', async () => {
  const { makeLocalCa } = await import('./local-connectors.mjs');
  const { request } = await import('node:https');
  const pki = makeLocalCa();
  assert.match(pki.ca, /BEGIN CERTIFICATE/);
  const service = await startLoopbackService('127.0.0.1', null, { tls: pki });
  assert.match(service.origin, /^https:\/\/127\.0\.0\.1:\d+$/);
  const get = ca => new Promise(resolve => {
    const req = request(`https://localhost:${service.port}/qa/t/probe`, { ca, agent: false }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', error => resolve(error.code));
    req.end();
  });
  try {
    assert.equal(await get(pki.ca), 200);
    assert.equal(await get(undefined), 'UNABLE_TO_VERIFY_LEAF_SIGNATURE');
    assert.equal(service.requests.length, 1);
  } finally {
    await service.close();
  }
});

test('the local CA covers further addresses only when they are named', async () => {
  const { makeLocalCa } = await import('./local-connectors.mjs');
  const { X509Certificate } = await import('node:crypto');
  const named = new X509Certificate(makeLocalCa('QA', ['10.1.0.5']).cert);
  assert.equal(named.checkIP('10.1.0.5'), '10.1.0.5');
  assert.equal(named.checkIP('127.0.0.1'), '127.0.0.1');
  assert.equal(new X509Certificate(makeLocalCa().cert).checkIP('10.1.0.5'), undefined);
});

test('a form-encoded request body is logged as fields (OAuth token requests)', async () => {
  const service = await startLoopbackService('127.0.0.1', (request, body) => ({ status: 200, json: { grant: body.grant_type } }));
  try {
    const reply = await fetch(service.origin + '/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', connection: 'close' },
      body: 'grant_type=authorization_code&code_verifier=v1' });
    assert.deepEqual(await reply.json(), { grant: 'authorization_code' });
    assert.deepEqual(service.requests[0].body, { grant_type: 'authorization_code', code_verifier: 'v1' });
  } finally {
    await service.close();
  }
});
