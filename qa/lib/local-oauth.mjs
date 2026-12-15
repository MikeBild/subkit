// Local synthetic OAuth 2.1 authorization server for the local-connector journeys (QA-11 AC-1,
// MCP "With account"): runs on http://localhost:<port> (doc local-servers.en.md L62-64: a local
// authorization server works over http and without server.public_base_url). It serves the
// authorization-server metadata, dynamic client registration, `authorize` with an automatic consent
// (PKCE S256 required) and `token` (authorization_code, refresh_token). Access tokens expire after
// `accessTtlSeconds`, so a journey can watch SubKit renew the sign-in on its own.
// Its JSONL log records endpoint, grant type, status and the serial number of an issued access
// token, never a code or token value.
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

export function authorizationServerMetadata(issuer) {
  return {
    issuer,
    authorization_endpoint: issuer + '/authorize',
    token_endpoint: issuer + '/token',
    registration_endpoint: issuer + '/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp'],
  };
}

// RFC 9728 metadata of a protected MCP resource whose sign-in lives at `issuer`.
export function protectedResourceMetadata(resource, issuer) {
  return { resource, authorization_servers: [issuer], bearer_methods_supported: ['header'] };
}

export function pkceHolds(verifier, challenge) {
  if (typeof verifier !== 'string' || typeof challenge !== 'string') return false;
  return createHash('sha256').update(verifier).digest('base64url') === challenge;
}

const secret = () => randomBytes(24).toString('base64url');

async function formOf(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  if ((req.headers['content-type'] ?? '').includes('application/json')) {
    try { return JSON.parse(text); } catch { return {}; }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

export async function startLocalOAuth({ hosts, port, log, accessTtlSeconds = 20, now = Date.now }) {
  const clients = new Map(); // client_id -> { redirect_uris }
  const codes = new Map(); // code -> { client_id, redirect_uri, challenge }
  const access = new Map(); // access token -> { serial, expires }
  const refresh = new Map(); // refresh token -> { client_id }
  let serial = 0;
  let issuer = null;
  const record = entry => appendFileSync(log, JSON.stringify({ ts: new Date().toISOString(), kind: 'oauth', ...entry }) + '\n');

  const issue = () => {
    serial += 1;
    const token = secret();
    const renewal = secret();
    access.set(token, { serial, expires: now() + accessTtlSeconds * 1000 });
    return { token, renewal, body: { access_token: token, token_type: 'Bearer', expires_in: accessTtlSeconds, refresh_token: renewal, scope: 'mcp' } };
  };

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { connection: 'close', 'cache-control': 'no-store', ...(body ? { 'content-type': 'application/json' } : {}), ...headers });
    res.end(body ? JSON.stringify(body) : undefined);
  };

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://local');
    const host = req.headers.host ?? null;
    if (req.method === 'GET' && (url.pathname === '/.well-known/oauth-authorization-server' || url.pathname === '/.well-known/openid-configuration')) {
      record({ host, endpoint: 'metadata', path: url.pathname, status: 200 });
      return send(res, 200, authorizationServerMetadata(issuer));
    }
    if (req.method === 'POST' && url.pathname === '/register') {
      const body = await formOf(req);
      const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter(u => typeof u === 'string') : [];
      if (uris.length === 0) {
        record({ host, endpoint: 'register', status: 400 });
        return send(res, 400, { error: 'invalid_redirect_uri' });
      }
      const client_id = 'qa-client-' + (clients.size + 1);
      clients.set(client_id, { redirect_uris: uris });
      record({ host, endpoint: 'register', status: 201, client_id, redirect_uris: uris });
      return send(res, 201, { ...body, client_id, client_id_issued_at: Math.floor(now() / 1000), token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
    }
    if (req.method === 'GET' && url.pathname === '/authorize') {
      const q = Object.fromEntries(url.searchParams);
      const client = clients.get(q.client_id);
      const valid = client && client.redirect_uris.includes(q.redirect_uri) && q.response_type === 'code'
        && q.code_challenge_method === 'S256' && typeof q.code_challenge === 'string';
      if (!valid) {
        record({ host, endpoint: 'authorize', status: 400, client_id: q.client_id ?? null });
        return send(res, 400, { error: 'invalid_request' });
      }
      // Automatic consent: the synthetic user always agrees.
      const code = secret();
      codes.set(code, { client_id: q.client_id, redirect_uri: q.redirect_uri, challenge: q.code_challenge });
      const back = new URL(q.redirect_uri);
      back.searchParams.set('code', code);
      if (q.state !== undefined) back.searchParams.set('state', q.state);
      back.searchParams.set('iss', issuer);
      record({ host, endpoint: 'authorize', status: 302, client_id: q.client_id, redirect_uri: q.redirect_uri, resource: q.resource ?? null });
      return send(res, 302, null, { location: back.toString() });
    }
    if (req.method === 'POST' && url.pathname === '/token') {
      const body = await formOf(req);
      if (body.grant_type === 'authorization_code') {
        const grant = codes.get(body.code);
        codes.delete(body.code);
        const holds = grant && grant.client_id === body.client_id && grant.redirect_uri === body.redirect_uri && pkceHolds(body.code_verifier, grant.challenge);
        if (!holds) {
          record({ host, endpoint: 'token', grant_type: body.grant_type, status: 400, serial: null });
          return send(res, 400, { error: 'invalid_grant' });
        }
        const issued = issue();
        refresh.set(issued.renewal, { client_id: body.client_id, initialSerial: serial });
        record({ host, endpoint: 'token', grant_type: body.grant_type, status: 200, serial });
        return send(res, 200, issued.body);
      }
      if (body.grant_type === 'refresh_token') {
        const known = refresh.get(body.refresh_token);
        if (!known || (body.client_id && body.client_id !== known.client_id)) {
          record({ host, endpoint: 'token', grant_type: body.grant_type, status: 400, serial: null });
          return send(res, 400, { error: 'invalid_grant' });
        }
        refresh.delete(body.refresh_token);
        const issued = issue();
        refresh.set(issued.renewal, known);
        record({ host, endpoint: 'token', grant_type: body.grant_type, status: 200, serial, initial_serial: known.initialSerial });
        return send(res, 200, issued.body);
      }
      record({ host, endpoint: 'token', grant_type: body.grant_type ?? null, status: 400, serial: null });
      return send(res, 400, { error: 'unsupported_grant_type' });
    }
    record({ host, endpoint: null, path: url.pathname, status: 404 });
    return send(res, 404, { error: 'not_found' });
  };

  const servers = [];
  for (const host of hosts) {
    const server = createServer((req, res) => void handler(req, res));
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(servers.length ? servers[0].address().port : port, host, resolve); });
    servers.push(server);
  }
  issuer = `http://localhost:${servers[0].address().port}`;

  // Is `authorization` a valid, unexpired access token? `serial` tells which issuance it was.
  const accessOf = authorization => {
    const match = /^Bearer\s+(\S+)$/.exec(authorization ?? '');
    const known = match ? access.get(match[1]) : undefined;
    if (!known) return { valid: false, serial: null };
    return { valid: known.expires > now(), serial: known.serial };
  };

  return { issuer, accessOf, servers, close: () => Promise.all(servers.map(s => new Promise(r => s.close(r)))) };
}
