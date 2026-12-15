import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { authorizationServerMetadata, pkceHolds, protectedResourceMetadata, startLocalOAuth } from './local-oauth.mjs';

const challengeOf = verifier => createHash('sha256').update(verifier).digest('base64url');

test('authorization-server metadata names every endpoint under the issuer, PKCE S256 and public clients', () => {
  const meta = authorizationServerMetadata('http://localhost:9000');
  assert.equal(meta.issuer, 'http://localhost:9000');
  assert.equal(meta.authorization_endpoint, 'http://localhost:9000/authorize');
  assert.equal(meta.token_endpoint, 'http://localhost:9000/token');
  assert.equal(meta.registration_endpoint, 'http://localhost:9000/register');
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(meta.grant_types_supported, ['authorization_code', 'refresh_token']);
  assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none']);
});

test('protected-resource metadata points the MCP resource at the local issuer', () => {
  assert.deepEqual(protectedResourceMetadata('http://127.0.0.2:5/mcp/oauth', 'http://localhost:9000'), {
    resource: 'http://127.0.0.2:5/mcp/oauth', authorization_servers: ['http://localhost:9000'], bearer_methods_supported: ['header'] });
});

test('pkceHolds checks S256 only', () => {
  assert.equal(pkceHolds('verifier-1234567890', challengeOf('verifier-1234567890')), true);
  assert.equal(pkceHolds('other', challengeOf('verifier-1234567890')), false);
  assert.equal(pkceHolds(undefined, challengeOf('x')), false);
});

test('register, authorize with automatic consent, code exchange and refresh; tokens expire and never reach the log', async () => {
  const log = join(mkdtempSync(join(tmpdir(), 'qa-oauth-')), 'oauth.jsonl');
  let clock = 1_000_000;
  const oauth = await startLocalOAuth({ hosts: ['127.0.0.1'], port: 0, log, accessTtlSeconds: 30, now: () => clock });
  try {
    const base = oauth.issuer;
    assert.match(base, /^http:\/\/localhost:\d+$/);
    const at = path => base.replace('localhost', '127.0.0.1') + path;
    const meta = await (await fetch(at('/.well-known/oauth-authorization-server'))).json();
    assert.equal(meta.issuer, base);
    const redirect = 'http://127.0.0.1:1/v1/connectors/mcp/oauth/callback';
    const registered = await fetch(at('/register'), { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] }) });
    assert.equal(registered.status, 201);
    const client = await registered.json();
    const verifier = 'v'.repeat(50);
    const query = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: redirect, state: 's1',
      code_challenge: challengeOf(verifier), code_challenge_method: 'S256' });
    const wrongRedirect = await fetch(at('/authorize?' + query.toString().replace(encodeURIComponent(redirect), encodeURIComponent('http://evil.example/cb'))), { redirect: 'manual' });
    assert.equal(wrongRedirect.status, 400);
    const consent = await fetch(at('/authorize?' + query), { redirect: 'manual' });
    assert.equal(consent.status, 302);
    const back = new URL(consent.headers.get('location'));
    assert.equal(back.origin + back.pathname, redirect);
    assert.equal(back.searchParams.get('state'), 's1');
    assert.equal(back.searchParams.get('iss'), base);
    const token = body => fetch(at('/token'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
    const badPkce = await token({ grant_type: 'authorization_code', code: back.searchParams.get('code'), code_verifier: 'nope', client_id: client.client_id, redirect_uri: redirect });
    assert.equal(badPkce.status, 400);
    const consent2 = await fetch(at('/authorize?' + query), { redirect: 'manual' });
    const code = new URL(consent2.headers.get('location')).searchParams.get('code');
    const issued = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: client.client_id, redirect_uri: redirect });
    assert.equal(issued.status, 200);
    const first = await issued.json();
    assert.equal(first.token_type, 'Bearer');
    assert.equal(first.expires_in, 30);
    assert.deepEqual(oauth.accessOf('Bearer ' + first.access_token), { valid: true, serial: 1 });
    assert.equal((await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: client.client_id, redirect_uri: redirect })).status, 400, 'a code is single-use');
    clock += 31_000;
    assert.deepEqual(oauth.accessOf('Bearer ' + first.access_token), { valid: false, serial: 1 });
    const renewed = await (await token({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: client.client_id })).json();
    assert.deepEqual(oauth.accessOf('Bearer ' + renewed.access_token), { valid: true, serial: 2 });
    assert.deepEqual(oauth.accessOf('Bearer nonsense'), { valid: false, serial: null });
    assert.deepEqual(oauth.accessOf(undefined), { valid: false, serial: null });
    const text = readFileSync(log, 'utf8');
    for (const secret of [first.access_token, first.refresh_token, renewed.access_token, code]) assert.ok(!text.includes(secret));
    const lines = text.trim().split('\n').map(l => JSON.parse(l));
    assert.equal(lines.find(l => l.grant_type === 'refresh_token' && l.status === 200)?.initial_serial, 1);
    assert.deepEqual(lines.filter(l => l.endpoint === 'token').map(l => [l.grant_type, l.status, l.serial]),
      [['authorization_code', 400, null], ['authorization_code', 200, 1], ['authorization_code', 400, null], ['refresh_token', 200, 2]]);
  } finally {
    await oauth.close();
  }
});
