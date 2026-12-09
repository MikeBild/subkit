// QA-9 journey J7 (success with controls, AC-6): a self-hosted operator connects local test services
// with every sign-in the chapter names: none (the default for local addresses), an API key as Bearer,
// an API key in a header they name, and OAuth for an MCP server whose authorization server also runs
// locally, without `server.public_base_url`. The services check the sign-in themselves and log it.
// Row J7 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { all, connectorSteps, exactGets, MCP_TOOL, mcpDiscoveryRequests, mcpHandler, now, operatorEvidence, probeReached, receiverTrace, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'operator-signs-in-to-local-test-server';
export const evidence = results => operatorEvidence(ID, sourceUrl(62), results);
export const EXPECTATION = 'signed_in';

/** A service that answers only when `accept(headers)` holds and records each decision. */
export function guarded(accept, decisions, inner = null) {
  return (request, body) => {
    const accepted = accept(request.headers);
    const answer = accepted
      ? (inner ? inner(request, body) : { status: 200, json: { ok: true, signed_in: true } })
      : { status: 401, json: { error: 'unauthorized' } };
    const url = new URL(request.url, 'http://fixture.invalid');
    const decision = { method: request.method, path: url.pathname, ...(url.search ? { query: true } : {}), accepted };
    if (body?.method !== undefined) decision.rpc = body.method;
    if (answer.json?.result?.tools) decision.tools = answer.json.result.tools.map(tool => tool.name);
    decisions.push(decision);
    return answer;
  };
}

/** True when the OAuth redirect_uri points at the engine's own local address (no public base URL). */
export function engineLocal(redirectUri, base) {
  try {
    const u = new URL(redirectUri), b = new URL(base);
    return ['127.0.0.1', 'localhost'].includes(u.hostname) && u.port === b.port && u.pathname === '/v1/connectors/mcp/oauth/callback';
  } catch {
    return false;
  }
}

/** The service's decision on the saved probe path, taken from the probe's own window
 * (`probe_decisions`). Without the window: null (inconclusive). */
const probeDecision = (leg, verdict) => probeReached(true, windowOf(leg, 'probe_decisions'),
  d => exactGets(d, ['/qa/signin/probe']) && d[0].accepted === verdict);
const accepted = leg => all(leg.probe?.status === 200 && leg.probe.body?.ok === true && leg.probe.body.status === 200 &&
  exactGets(leg.decisions, ['/qa/signin/probe']) && leg.decisions[0].accepted === true, probeDecision(leg, true));
const refused = leg => all(leg.probe?.status === 200 && leg.probe.body?.ok === false &&
  leg.probe.body.status === 401 && leg.probe.body.error_code === 'credential_invalid' &&
  exactGets(leg.decisions, ['/qa/signin/probe']) && leg.decisions[0].accepted === false, probeDecision(leg, false));

const protectedMetadata = new Set(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']);
const issuerMetadata = new Set(['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration']);
const fixtureTool = tools => Array.isArray(tools) && tools.length === 1 && tools[0] === MCP_TOOL.name;
const postAt = (r, path) => r?.method === 'POST' && r.path === path && !r.query && r.rpc === undefined;

function issuerReads(requests) {
  const paths = requests.map(r => r?.path);
  return exactGets(requests, paths) && paths.every(path => issuerMetadata.has(path)) && new Set(paths).size === paths.length;
}

function issuedAuthorizationCode(oauth) {
  if (oauth.token_status !== 200 || oauth.token_requests !== 1 || oauth.token_grants?.length !== 1 ||
      oauth.token_grants[0] !== 'authorization_code' || !Array.isArray(oauth.as_requests)) return false;
  const requests = oauth.as_requests;
  if (oauth.as_count !== requests.length) return false;
  const browser = requests.findIndex(r => r?.method === 'GET' && r.path === '/authorize' && r.query === true);
  if (browser < 2 || !postAt(requests[browser - 1], '/register') || !postAt(requests.at(-1), '/token')) return false;
  return issuerReads(requests.slice(0, browser - 1)) && issuerReads(requests.slice(browser + 1, -1));
}

// Within one authorization step the client can receive an MCP challenge and read its metadata.
function authorizationRequests(rows) {
  const seen = new Set();
  for (const row of rows) {
    if (row.query || seen.has(row.path)) return false;
    seen.add(row.path);
    if (row.method === 'GET' && protectedMetadata.has(row.path) && row.rpc === undefined) continue;
    if (row.method !== 'POST' || row.path !== '/mcp' || row.rpc !== 'initialize' || row.accepted !== false) return false;
  }
  return true;
}

// Scoped to this journey and SDK 2.4.0 (75b1f064d); owner decision #1027.
// Keep every row, including the GET stream, and require either owner-approved post-initialization order.
function authenticatedDiscovery(rows, negotiated = false) {
  if (negotiated) {
    const toolsFirst = rows[3]?.rpc === 'tools/list';
    const completion = toolsFirst ? [['POST', 'tools/list'], ['GET', undefined]] : [['GET', undefined], ['POST', 'tools/list']];
    const expected = [
      ['POST', 'server/discover'], ['POST', 'initialize'],
      ['POST', 'notifications/initialized'], ...completion,
    ];
    return rows.length === expected.length && rows.every((r, i) =>
      r.path === '/mcp' && !r.query && r.accepted === true &&
      r.method === expected[i][0] && r.rpc === expected[i][1]) && fixtureTool(rows[toolsFirst ? 3 : 4].tools);
  }
  return mcpDiscoveryRequests(rows, '/mcp') && rows.every(d => d.accepted === true) &&
    fixtureTool(rows.find(d => d.rpc === 'tools/list').tools);
}

/** Match every receiver row to its own token decision and returned tools in the same operation. */
function inspectedWithToken(oauth) {
  const { mcp_requests: requests, mcp_decisions: decisions, authorize_end: auth, probe_start: probe, inspect_start: inspect } = oauth;
  if (!Array.isArray(requests) || !Array.isArray(decisions) || decisions.length !== requests.length ||
      ![auth, probe, inspect].every(Number.isInteger) || auth < 1 || probe < auth || inspect <= probe || inspect >= requests.length) return false;
  if (!requests.every((r, i) => {
    const d = decisions[i];
    return r && d && d.method === r.method && d.path === r.path && d.query === r.query && d.rpc === r.rpc;
  })) return false;
  const negotiated = requests.some(r => r.rpc === 'server/discover') || oauth.connector !== undefined;
  if (negotiated) {
    const connector = oauth.connector;
    if (!connector || connector.id !== oauth.connector_id || connector.environment !== 'dev' ||
        typeof oauth.receiver_origin !== 'string' ||
        connector.base_url !== oauth.receiver_origin + '/mcp' ||
        !requests.every(r => r.origin === oauth.receiver_origin)) return false;
  }
  const start = decisions.slice(0, auth);
  return authorizationRequests(start) && start.some(r => protectedMetadata.has(r.path)) &&
    authorizationRequests(decisions.slice(auth, probe)) && authenticatedDiscovery(decisions.slice(probe, inspect), negotiated) &&
    authenticatedDiscovery(decisions.slice(inspect), negotiated);
}

/** Pure verdict. `signed_in`: none, Bearer and header legs are accepted by the service on every
 * request; the wrong-key control is refused by the service (so the check can fail); OAuth: the engine
 * read the local authorization server, sent the browser to it with a redirect_uri on the engine's
 * own local address, exchanged the code at the local token endpoint, and the MCP server accepted the
 * issued token, listing its tool. `no_sign_in`: the service refused the Bearer and the header leg. */
export function decide(o, expectation = EXPECTATION) {
  if (!o.none || !o.bearer || !o.header || !o.wrong_key || !o.oauth) return 'failed';
  const oauth = o.oauth;
  const oauthOk = oauth.authorize_status === 200 && oauth.authorize_code === null && oauth.redirect_uri_local === true && oauth.callback_status === 200 &&
    oauth.inspect_status === 200 && oauth.probe?.status === 200 && oauth.probe.body?.ok === true &&
    fixtureTool(oauth.inspect_tools) && issuedAuthorizationCode(oauth) && inspectedWithToken(oauth);
  const savedDefault = o.none.auth_type_omitted === true && o.none.read_status === 200 &&
    typeof o.none.connector_id === 'string' && o.none.stored_id === o.none.connector_id && o.none.auth_type === 'none';
  // Source proof for the run receipt.
  if (expectation !== 'signed_in') return verdictOf(refused(o.bearer), refused(o.header));
  return verdictOf(savedDefault, accepted(o.none), o.none.authorization_sent === false && o.none.decisions?.[0]?.authorization === false,
    accepted(o.bearer), accepted(o.header), refused(o.wrong_key), oauthOk);
}

/** Local OAuth server used by the MCP sign-in journey. */
export async function startLocalIssuer(issued, oauthLog) {
  const pendingCodes = new Set();
  const service = await startLoopbackService('127.0.0.1', (request, body) => {
    const url = new URL(request.url, 'http://x');
    if (url.pathname === '/.well-known/oauth-authorization-server' || url.pathname === '/.well-known/openid-configuration')
      return { status: 200, json: { issuer: asOrigin, authorization_endpoint: asOrigin + '/authorize', token_endpoint: asOrigin + '/token',
        registration_endpoint: asOrigin + '/register', response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] } };
    if (url.pathname === '/register') return { status: 201, json: { client_id: 'qa-local-client', redirect_uris: body.redirect_uris ?? [], token_endpoint_auth_method: 'none' } };
    if (request.method === 'GET' && url.pathname === '/authorize') {
      oauthLog.authorize.push({ redirect_uri: url.searchParams.get('redirect_uri'), has_challenge: url.searchParams.has('code_challenge') });
      const back = new URL(url.searchParams.get('redirect_uri'));
      const code = randomUUID();
      pendingCodes.add(code);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state'));
      back.searchParams.set('iss', asOrigin);
      return { status: 302, json: {}, headers: { location: back.href } };
    }
    if (request.method === 'POST' && url.pathname === '/token') {
      const accepted = body.grant_type === 'authorization_code' && pendingCodes.delete(body.code);
      oauthLog.token.push({ grant_type: body.grant_type ?? null, status: accepted ? 200 : 400 });
      if (!accepted) return { status: 400, json: { error: 'invalid_grant' } };
      return { status: 200, json: { access_token: issued, token_type: 'Bearer', expires_in: 3600, refresh_token: 'qa-refresh-' + randomUUID() } };
    }
    return { status: 404, json: { error: 'not found' } };
  });
  const asOrigin = `http://localhost:${service.port}`;
  return service;
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; loopback services that check the sign-in; the browser step of OAuth done by the journey against the local authorization server';
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Connect local services that expect no sign-in, an API key, or OAuth with a local authorization server, without a public engine address.',
    action: 'HTTP connector to localhost with the sign-in choice omitted. A separate reader fetches its saved authentication type. Other connectors use bearer (POST /v1/connectors/{id}/credentials mode bearer), header X-API-Key (mode header), and a header connector with a wrong key (control); an mcp connector (oauth2) to a local MCP server whose authorization server runs on another localhost port: POST /v1/connectors/{id}/mcp/authorize, open the authorization_url, follow the redirect to GET /v1/connectors/mcp/oauth/callback, then POST /v1/connectors/{id}/test and /mcp/inspect.',
    expected: '"Local services start without sign-in. If your service expects one, choose it in the connector: API key: SubKit sends the key as Authorization: Bearer <key> or in a header you name, for example X-API-Key. OAuth (MCP): The MCP server names its own authorization server, which may also run locally, for example on http://localhost:9000. Sign in once in the browser. After that, SubKit renews the sign-in on its own, even when server.public_base_url is not set." "HTTPS is required only for remote authorization servers."',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-6; design.md row J7' };
  const services = [];
  await runJourney(row, async () => {
    const apiKey = 'qa-local-key-' + randomUUID();
    const decisions = { none: [], bearer: [], header: [], wrong: [], mcp: [] };
    const plain = await startLoopbackService('127.0.0.1', (request) => { decisions.none.push({ method: request.method, path: request.url, accepted: true,
      authorization: Boolean(request.headers.authorization) }); return { status: 200, json: { ok: true } }; });
    const bearer = await startLoopbackService('127.0.0.1', guarded(h => h.authorization === 'Bearer ' + apiKey, decisions.bearer));
    const header = await startLoopbackService('127.0.0.1', guarded(h => h['x-api-key'] === apiKey, decisions.header));
    const wrong = await startLoopbackService('127.0.0.1', guarded(h => h['x-api-key'] === apiKey, decisions.wrong));
    // OAuth: a local authorization server and a local MCP server that only accepts its tokens.
    const issued = 'qa-access-' + randomUUID();
    const oauthLog = { token: [], authorize: [] };
    let mcpOrigin = '';
    const as = await startLocalIssuer(issued, oauthLog);
    const mcpInner = mcpHandler();
    const mcp = await startLoopbackService('127.0.0.1', (request, body) => {
      const path = new URL(request.url, 'http://x').pathname;
      if (request.method === 'GET' && protectedMetadata.has(request.url)) {
        decisions.mcp.push({ method: request.method, path });
        return { status: 200, json: { resource: mcpOrigin + '/mcp', authorization_servers: [asOrigin] } };
      }
      const answer = guarded(h => h.authorization === 'Bearer ' + issued, decisions.mcp, mcpInner)(request, body);
      return answer.status !== 401 ? answer : { ...answer,
        headers: { 'www-authenticate': `Bearer resource_metadata="${mcpOrigin}/.well-known/oauth-protected-resource"` } };
    });
    services.push(plain, bearer, header, wrong, as, mcp);
    const asOrigin = `http://localhost:${as.port}`;
    mcpOrigin = `http://localhost:${mcp.port}`;
    const { key, reader } = await journey.owner();
    const steps = connectorSteps(journey);
    const at = now();
    const http = async (name, service, auth_type, credential) => {
      const body = { name: 'QA local sign-in ' + name,
        slug: 'qa-signin-' + name + '-' + randomUUID().slice(0, 8), driver: 'http', environment: 'dev', base_url: `http://localhost:${service.port}`,
        config: { probe_endpoint: { method: 'GET', path: '/qa/signin/probe', expected_status: [200, 200] } } };
      if (auth_type !== undefined) body.auth_type = auth_type;
      const created = await journey.ok('/v1/connectors', { key, method: 'POST', body }, [201]);
      if (credential) await journey.ok(`/v1/connectors/${created.id}/credentials`, { key, method: 'POST', body: credential }, [200, 201]);
      const probe = await within(decisions[name], () => steps.probe(key, created.id));
      return { connector_id: created.id, auth_type: created.auth_type, auth_type_omitted: !Object.hasOwn(body, 'auth_type'), probe: probe.result,
        probe_decisions: probe.hits };
    };
    const defaultLeg = await http('none', plain);
    const saved = await journey.api(`/v1/connectors/${defaultLeg.connector_id}`, { key: reader });
    const none = { ...defaultLeg, read_status: saved.status, stored_id: saved.result?.id, auth_type: saved.result?.auth_type,
      decisions: decisions.none };
    none.authorization_sent = decisions.none.some(d => d.authorization);
    const bearerLeg = { ...(await http('bearer', bearer, 'bearer', { mode: 'bearer', token: apiKey })), decisions: decisions.bearer };
    const headerLeg = { ...(await http('header', header, 'header', { mode: 'header', headers: { 'X-API-Key': apiKey } })), decisions: decisions.header };
    const wrongLeg = { ...(await http('wrong', wrong, 'header', { mode: 'header', headers: { 'X-API-Key': 'not-the-key' } })), decisions: decisions.wrong };
    // OAuth leg.
    const created = await journey.ok('/v1/connectors', { key, method: 'POST', body: { name: 'QA local MCP with OAuth', slug: 'qa-signin-oauth-' + randomUUID().slice(0, 8),
      driver: 'mcp', auth_type: 'oauth2', environment: 'dev', base_url: mcpOrigin + '/mcp' } }, [201]);
    const authorize = await journey.api(`/v1/connectors/${created.id}/mcp/authorize`, { key, method: 'POST' });
    const authorizeEnd = mcp.requests.length;
    let callbackStatus = null;
    let redirectUri = null;
    if (authorize.status === 200 && authorize.result?.authorization_url) {
      const toAs = await fetch(authorize.result.authorization_url, { redirect: 'manual', headers: { connection: 'close' } });
      const back = toAs.headers.get('location');
      redirectUri = oauthLog.authorize[0]?.redirect_uri ?? null;
      if (back && back.startsWith(process.env.QA_BASE)) {
        const path = new URL(back).pathname;
        const reply = await fetch(back, { redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { connection: 'close' } });
        await reply.text();
        journey.report.http.push({ at: now(), method: 'GET', path, status: reply.status, code: null });
        callbackStatus = reply.status;
      }
    }
    const probeStart = mcp.requests.length;
    const oprobe = await steps.probe(key, created.id);
    const inspectStart = mcp.requests.length;
    const inspect = await journey.api(`/v1/connectors/${created.id}/mcp/inspect`, { key, method: 'POST' });
    const savedMcp = await journey.ok(`/v1/connectors/${created.id}`, { key: reader });
    const redirectLocal = engineLocal(redirectUri, process.env.QA_BASE);
    const oauth = { connector_id: created.id,
      connector: { id: savedMcp.id, environment: savedMcp.environment, base_url: savedMcp.base_url },
      receiver_origin: mcpOrigin, authorize_status: authorize.status, authorize_code: authorize.result?.code ?? null,
      authorize_message: authorize.result?.message ?? null, redirect_uri: redirectUri?.replace(/:\d+\//, ':<engine>/') ?? null, redirect_uri_local: redirectLocal,
      pkce: oauthLog.authorize[0]?.has_challenge ?? null, token_requests: oauthLog.token.length, token_status: oauthLog.token[0]?.status ?? null, token_grants: oauthLog.token.map(t => t.grant_type),
      callback_status: callbackStatus, probe: oprobe, inspect_status: inspect.status, inspect_tools: (inspect.result?.tools ?? []).map(t => t.name),
      authorize_end: authorizeEnd, probe_start: probeStart, inspect_start: inspectStart, mcp_decisions: decisions.mcp,
      as_count: as.requests.length, as_requests: receiverTrace(as.requests), mcp_requests: receiverTrace(mcp.requests).map((row, i) => ({ ...row, origin: 'http://' + mcp.requests[i].host_header })) };
    const observed = { at, none, bearer: bearerLeg, header: headerLeg, wrong_key: wrongLeg, oauth };
    row.observed = observed;
    const d = l => `probe ok=${l.probe.body?.ok}${l.probe.body?.detail ? ` (${l.probe.body.detail})` : ''}, service accepted ${l.decisions.filter(x => x.accepted).length} of ${l.decisions.length}`;
    row.outcome_readback = `none: stored ${none.auth_type} (GET ${none.read_status}), ${d(none)}, Authorization sent ${none.authorization_sent}. Bearer: ${d(bearerLeg)}. Header X-API-Key: ${d(headerLeg)}. Wrong key (control): ${d(wrongLeg)}. ` +
      `OAuth: authorize HTTP ${oauth.authorize_status} ${oauth.authorize_code ?? ''} ${String(oauth.authorize_message ?? '').slice(0, 120)}; redirect_uri ${oauth.redirect_uri} (engine-local ${redirectLocal}); ` +
      `token requests ${oauth.token_requests} ${oauth.token_grants.join(',')} (HTTP ${oauth.token_status}); callback HTTP ${callbackStatus}; probe ok=${oprobe.body?.ok}${oprobe.body?.detail ? ` (${oprobe.body.detail})` : ''}; ` +
      `inspect HTTP ${inspect.status} tools ${oauth.inspect_tools.join(', ') || 'none'}; MCP accepted ${decisions.mcp.filter(x => x.accepted).length} of ${decisions.mcp.length}.`;
    row.status = decide(observed, flipped() ? 'no_sign_in' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
