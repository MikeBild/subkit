import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { allowWorkspaceEgressWithKey } from './workspace-egress.mjs';

const connectorRule = { class: 'egress', area: 'http', connector_id: '7d8f1c2e-0000-4000-8000-000000000001', operation: null, mode: 'ask' };

async function engine(kind, rules) {
  const state = { rules, revision: 3, puts: 0, revoked: [], signedInWith: null };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const json = (status, body, headers = {}) => { response.writeHead(status, { 'content-type': 'application/json', ...headers }); response.end(JSON.stringify(body)); };
    const route = request.method + ' ' + url.pathname;
    if (route === 'GET /v1/identity/whoami') return json(200, { id: 'caller', kind });
    if (route === 'GET /v1/identity/users') return json(200, { items: [
      { id: 'member', role: 'member', status: 'active' }, { id: 'owner', role: 'admin', status: 'active' }] });
    if (route === 'POST /v1/identity/api-keys') {
      assert.equal(JSON.parse(raw).owner_id, 'owner');
      return json(201, { id: 'temporary', plaintext_key: 'person-key' });
    }
    if (route === 'DELETE /v1/identity/api-keys/temporary') { state.revoked.push('temporary'); response.writeHead(204); return response.end(); }
    if (route === 'GET /v1/identity/login/start') {
      response.writeHead(200, { 'content-type': 'text/html' });
      return response.end('<a class="button" href="http://public.example/v1/identity/login/start?provider=api-key&amp;login_state=s%2B1" data-auth-provider="api-key" data-testid="auth-provider-api-key">API key</a>');
    }
    if (route === 'POST /v1/identity/login/start') {
      const form = new URLSearchParams(raw);
      assert.equal(form.get('provider'), 'api-key');
      assert.equal(form.get('login_state'), 's+1');
      state.signedInWith = form.get('api_key');
      response.writeHead(302, { location: '/cockpit', 'set-cookie': 'subkit_session=abc; Path=/; HttpOnly' });
      return response.end();
    }
    assert.equal(request.headers.cookie, 'subkit_session=abc');
    if (route === 'GET /v1/cockpit/bootstrap') return json(200, { csrf_token: 'csrf' });
    if (route === 'GET /v1/workspace/approval-rules') return json(200, { tenant_id: 'tenant', revision: state.revision, rules: state.rules });
    if (route === 'PUT /v1/workspace/approval-rules') {
      const body = JSON.parse(raw);
      assert.equal(request.headers['x-subkit-csrf'], 'csrf');
      assert.deepEqual([body.expected_tenant_id, body.revision, body.adopt], ['tenant', state.revision, []]);
      state.rules = body.rules;
      state.revision += 1;
      state.puts += 1;
      return json(200, { tenant_id: 'tenant', revision: state.revision, rules: state.rules });
    }
    json(404, { code: 'not_found' });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { state, base: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}

test('a system key signs in as the administrator, replaces a workspace Ask and keeps other rules', async () => {
  const fake = await engine('system_account', [connectorRule, { area: 'workspace', connector_id: null, operation: null, mode: 'ask' }]);
  try {
    await allowWorkspaceEgressWithKey(fake.base, 'system-key');
    assert.equal(fake.state.signedInWith, 'person-key');
    assert.deepEqual(fake.state.revoked, ['temporary']);
    assert.deepEqual(fake.state.rules, [connectorRule,
      { class: 'egress', area: 'workspace', connector_id: null, operation: null, mode: 'allow' }]);
    await allowWorkspaceEgressWithKey(fake.base, 'system-key');
    assert.equal(fake.state.puts, 1);
  } finally { fake.close(); }
});

test('a person key signs in directly', async () => {
  const fake = await engine('user', []);
  try {
    await allowWorkspaceEgressWithKey(fake.base, 'person-key-direct');
    assert.equal(fake.state.signedInWith, 'person-key-direct');
    assert.deepEqual(fake.state.revoked, []);
    assert.equal(fake.state.rules.length, 1);
  } finally { fake.close(); }
});
