// Local ES256 OIDC issuer for journeys (QA-5 AC-0): discovery document and JWKS on 127.0.0.1,
// a fresh key pair per run, tokens with chosen claims, `iat` and `exp`. No external account.
//
//   const issuer = await startIssuer({ path: '/idp' });
//   issuer.url, issuer.jwksUri, issuer.mint({ sub, aud, ... }, { iat, exp, kid }), issuer.rotate()
//   issuer.requests (served paths, for evidence), await issuer.close()
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A key pair with its public JWK (pure apart from key generation). */
export function newKey(kid = randomUUID()) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' } };
}

/** Compact JWS (header.payload.signature) signed with ES256 in the JOSE (IEEE P1363) form. */
export function signJwt(key, payload, header = {}) {
  const input = encode({ alg: 'ES256', typ: 'JWT', kid: key.kid, ...header }) + '.' + encode(payload);
  return input + '.' + sign('sha256', Buffer.from(input), { key: key.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}

/** Claims of a token: `iat` defaults to now, `exp` to `iat + ttl`; explicit values win. */
export function claims(issuerUrl, chosen = {}, { now = Math.floor(Date.now() / 1000), ttl = 900 } = {}) {
  const iat = chosen.iat ?? now;
  return { iss: issuerUrl, sub: randomUUID(), iat, exp: iat + ttl, ...chosen };
}

// Browser sign-in uses the existing authorization-code + PKCE provider. Bearer
// journeys keep the discovery, key rotation and minting interface below.
export async function startIssuer({ path = '/idp', host = '127.0.0.1', browserLogin } = {}) {
  if (browserLogin) {
    const { startBrowserIssuer } = await import('../desktop/oidc-server-fixture/oidc-provider.mjs');
    return startBrowserIssuer({ ...browserLogin, host });
  }
  const keys = [newKey()];
  const requests = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    const body = url.pathname === path + '/.well-known/openid-configuration'
      ? { issuer: state.url, jwks_uri: state.jwksUri, id_token_signing_alg_values_supported: ['ES256'] }
      : url.pathname === path + '/jwks' ? { keys: keys.map(key => key.jwk) } : null;
    requests.push({ at: new Date().toISOString(), path: url.pathname, status: body ? 200 : 404 });
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body ?? { error: 'not_found' }));
  });
  await new Promise(resolve => server.listen(0, host, resolve));
  const url = `http://${host}:${server.address().port}${path}`;
  const state = {
    url, jwksUri: url + '/jwks', requests,
    get kid() { return keys.at(-1).kid; },
    /** Sign with the current key; `options.key` signs with a foreign key (not in the JWKS). */
    mint(chosen = {}, options = {}) {
      return signJwt(options.key ?? keys.at(-1), claims(url, chosen, options), options.header);
    },
    /** Publish a new current key next to the old one (`retire` drops the old ones). */
    rotate({ retire = false } = {}) {
      const key = newKey();
      if (retire) keys.splice(0, keys.length);
      keys.push(key);
      return key.kid;
    },
    close: () => new Promise(resolve => server.close(resolve)),
  };
  return state;
}
