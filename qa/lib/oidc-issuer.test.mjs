import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublicKey, verify } from 'node:crypto';
import { startIssuer } from './oidc-issuer.mjs';

const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString());
const verifyWith = (jwks, token) => {
  const [h, p, s] = token.split('.');
  const jwk = jwks.keys.find(key => key.kid === decode(h).kid);
  return Boolean(jwk) && verify('sha256', Buffer.from(h + '.' + p), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
};

test('serves discovery and JWKS on loopback and signs verifiable ES256 tokens with chosen claims', async () => {
  const issuer = await startIssuer();
  try {
    assert.match(issuer.url, /^http:\/\/127\.0\.0\.1:\d+\/idp$/);
    const discovery = await (await fetch(issuer.url + '/.well-known/openid-configuration')).json();
    assert.equal(discovery.issuer, issuer.url);
    assert.equal(discovery.jwks_uri, issuer.jwksUri);
    const jwks = await (await fetch(issuer.jwksUri)).json();
    const token = issuer.mint({ aud: 'app', tier: 'member', iat: 1000, exp: 2000 });
    const [header, payload] = token.split('.').map((part, i) => i < 2 ? decode(part) : part);
    assert.deepEqual([header.alg, header.kid], ['ES256', issuer.kid]);
    assert.deepEqual([payload.iss, payload.aud, payload.tier, payload.iat, payload.exp], [issuer.url, 'app', 'member', 1000, 2000]);
    assert.match(payload.sub, /^[0-9a-f-]{36}$/);
    assert.ok(verifyWith(jwks, token));
    assert.equal(verifyWith(jwks, token.slice(0, -4) + 'AAAA'), false);
  } finally { await issuer.close(); }
});

test('iat defaults to now and exp to iat + ttl; a rotated key appears in the JWKS', async () => {
  const issuer = await startIssuer({ path: '/other' });
  try {
    const payload = decode(issuer.mint({}, { now: 5000, ttl: 60 }).split('.')[1]);
    assert.deepEqual([payload.iat, payload.exp], [5000, 5060]);
    const old = issuer.kid;
    const fresh = issuer.rotate();
    assert.notEqual(fresh, old);
    const kids = (await (await fetch(issuer.jwksUri)).json()).keys.map(key => key.kid);
    assert.deepEqual(kids, [old, fresh]);
    issuer.rotate({ retire: true });
    assert.equal((await (await fetch(issuer.jwksUri)).json()).keys.length, 1);
    assert.equal((await fetch(issuer.url + '/missing')).status, 404);
    assert.ok(issuer.requests.some(r => r.path === '/other/jwks' && r.status === 200));
  } finally { await issuer.close(); }
});

test('a browser can sign in through the local issuer and redeem its one-time authorization code', async () => {
  const { createHash } = await import('node:crypto');
  const redirect = 'http://127.0.0.1:42100/v1/identity/login/callback';
  const issuer = await startIssuer({ browserLogin: { redirectOrigin: new URL(redirect).origin,
    clientId: 'qa-cockpit', email: 'admin@attention.example.test' } });
  try {
    const discovery = await (await fetch(issuer.url + '/.well-known/openid-configuration')).json();
    assert.ok(discovery.authorization_endpoint);
    const authorize = new URL(discovery.authorization_endpoint);
    const verifier = 'synthetic-verifier-'.repeat(3);
    authorize.search = new URLSearchParams({ response_type: 'code', client_id: 'qa-cockpit', redirect_uri: redirect,
      state: 'qa-state', nonce: 'qa-nonce', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url') });
    const page = await fetch(authorize);
    assert.equal(page.status, 200);
    const intent = (await page.text()).match(/name="intent" value="([^"]+)"/)[1];
    const confirmation = await fetch(authorize, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ intent }) });
    const callback = new URL(confirmation.headers.get('location'));
    assert.equal(callback.origin + callback.pathname, redirect);
    assert.equal(callback.searchParams.get('state'), 'qa-state');
    const form = new URLSearchParams({ grant_type: 'authorization_code', code: callback.searchParams.get('code'),
      code_verifier: verifier, client_id: 'qa-cockpit', redirect_uri: redirect });
    const redeem = () => fetch(discovery.token_endpoint, { method: 'POST', body: form });
    const response = await redeem();
    assert.equal(response.status, 200);
    const token = (await response.json()).id_token.split('.');
    const { keys } = await (await fetch(discovery.jwks_uri)).json();
    const key = createPublicKey({ key: keys.find(k => k.kid === decode(token[0]).kid), format: 'jwk' });
    assert.ok(verify('sha256', Buffer.from(token.slice(0, 2).join('.')), key, Buffer.from(token[2], 'base64url')));
    const claims = decode(token[1]);
    assert.deepEqual([claims.iss, claims.aud, claims.email, claims.nonce],
      [issuer.url, 'qa-cockpit', 'admin@attention.example.test', 'qa-nonce']);
    assert.equal((await redeem()).status, 400);
  } finally { await issuer.close(); }
});
