// QA-9 journey J8 (justified rejection, AC-7): a remote service cannot turn a connector against the
// engine's own computer. A remote origin answers 302 to a loopback service, and a remote MCP server
// announces a loopback token_endpoint for its OAuth sign-in. Both are refused; the loopback service,
// reachable through its own connector (positive control), receives nothing from the remote legs.
// "Remote" is the host's own non-loopback address, reachable because `egress.mode: permissive` opens
// private addresses (setting table: "You do not need egress.mode: permissive for local services.");
// it is not a local address in the chapter's sense, so the remote-origin rule applies to it.
// OAuth sign-in outside the connector's own local address needs HTTPS (#1261), so the remote MCP
// server speaks TLS under a run-local CA that local.sh hands to the Engine. A full connector
// response needs Egress consent (#1366), so the redirect call runs under a grant for that one GET.
// Row J8 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { consentVerified, withFixtureConsent } from '../../lib/functional-connector-consent.mjs';
import { all, CHAPTER_PATH, connectorSteps, exactGets, makeLocalCa, now, operatorEvidence, probeReached, quotedSourceUrls, receiverTrace, sourceUrl, startLoopbackService, verdictOf, windowOf, within, withinEach } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'remote-origin-cannot-redirect-connector-to-loopback';
export async function evidence(results, options) {
  const chapter = sourceUrl(38, CHAPTER_PATH, options?.commit);
  const routeUrls = await quotedSourceUrls('apps/engine/src/http/routes/connectors/mcp.ts', [
    '"mcp_authorization_failed",', 'return failed("exchange_failed");',
  ], options);
  return { ...operatorEvidence(ID, chapter, results), expected_urls: [chapter, ...routeUrls] };
}
export const EXPECTATION = 'refused';
/** Troubleshooting row: "local_target_from_remote_origin | A remote service tried to redirect SubKit to a local address." */
export const REASON = 'local_target_from_remote_origin';

/** The host's first non-internal IPv4 address (a non-local, private address). */
export const remoteAddress = (interfaces = networkInterfaces()) =>
  Object.values(interfaces).flat().find(a => a && !a.internal && a.family === 'IPv4' && !a.address.startsWith('127.'))?.address ?? null;

const reasonForTarget = REASON + ': 127.0.0.1';
/** An approved call follows no redirect at all (http/dispatch.ts, AuthorityDispatchError), so it can stop
 * before the local-target rule names its reason. The probe has to name that reason in every run. */
const callRefusals = [reasonForTarget, 'The redirect target requires separate authorization; no redirect was followed.'];

/** Each operation's own windows: the remote origin logged exactly its one hop, the loopback service
 * nothing. Without the windows: null (inconclusive). */
const hopWindow = (leg, op, hop) => !windowOf(leg, op + '_remote') || !Number.isInteger(leg[op + '_loopback_hits']) ? null
  : exactGets(leg[op + '_remote'], [hop]) && leg[op + '_loopback_hits'] === 0;
function deniedRedirect(leg) {
  const hop = `/qa/${leg.marker}/hop`;
  return all(consentVerified(leg.consent),
    exactGets(leg.remote_requests, [hop, hop]) && leg.remote_hits === 2 && leg.loopback_hits === 0 &&
    leg.probe?.status === 200 && leg.probe.body?.ok === false && leg.probe.body.detail === reasonForTarget &&
    leg.call?.status === 422 && leg.call.body?.code === 'unprocessable_entity' && callRefusals.includes(leg.call.body.message),
    hopWindow(leg, 'probe', hop), hopWindow(leg, 'call', hop));
}

// The remote fixture serves these metadata documents and the registration endpoint.
function metadataRead(requests) {
  const [resource, issuer] = requests;
  return requests.length === 2 && exactGets(requests, [resource?.path, issuer?.path]) &&
    ['/.well-known/oauth-protected-resource/qa/mcp', '/.well-known/oauth-protected-resource'].includes(resource.path) &&
    ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'].includes(issuer.path);
}

// signin-result.ts:245 renders the exchange failure page at 400. ui.ts:256 marks
// the result kind and signin-result.ts:69 names the heading.
export function callbackObservation(status, contentType, html) {
  const media_type = contentType?.split(';')[0].trim().toLowerCase() ?? null;
  if (media_type !== 'text/html') return { status, body: { media_type } };
  const parser = fileURLToPath(new URL('./callback_page.py', import.meta.url));
  const marker = JSON.parse(execFileSync('python3', [parser], { input: html, encoding: 'utf8' }));
  return { status, body: { media_type, ...marker } };
}

// Both public errors can have other causes. Match the pinned route's failure log for
// this freshly created connector, and retain only recognized local-target diagnostics.
const targetErrors = new Set([reasonForTarget, 'private_ip_blocked: 127.0.0.1', 'local_target_outside_connector: 127.0.0.1']);
export async function readMcpFailure(lines, connectorId, since, until) {
  let failure = null;
  for await (const line of lines) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event?.module !== 'mcp_oauth' || event.connector_id !== connectorId ||
        typeof event.ts !== 'string' || event.ts < since || event.ts > until ||
        !['authorize.failed', 'callback.exchange_failed'].includes(event.action)) continue;
    if (failure) return null;
    failure = { connector_id: event.connector_id, action: event.action, ts: event.ts, error_class: event.error_class,
      error: targetErrors.has(event.error) ? event.error : null,
      // Diagnosis only, never part of the verdict: the bare reason code of any other refusal.
      reason: /^([a-z_]{1,64}): /.exec(event.error ?? '')?.[1] ?? null };
  }
  return failure;
}

function deniedMcp(leg) {
  const { authorize, callback } = leg;
  if (!Array.isArray(leg.remote_requests) || leg.remote_hits !== leg.remote_requests.length) return false;
  // The Engine may first ask the MCP server itself, whose 401 names the protected resource metadata.
  const [first] = leg.remote_requests;
  const asked = first?.method === 'POST' && first.path === '/qa/mcp' && first.rpc === 'initialize' && !first.query ? 1 : 0;
  const requests = leg.remote_requests.slice(asked);
  const startCount = leg.authorize_count - asked;
  if (leg.loopback_hits !== 0 ||
      (startCount !== 2 && startCount !== 3) || startCount > requests.length) return false;
  if (!metadataRead(requests.slice(0, 2))) return false;
  if (startCount === 3) {
    const register = requests[2];
    if (register?.method !== 'POST' || register.path !== '/register' || register.query || register.rpc) return false;
  }
  const exchange = requests.slice(startCount);
  const failure = leg.policy_failure;
  if (!leg.connector_id || failure?.connector_id !== leg.connector_id ||
      failure.error_class !== 'EgressBlockedError' || !targetErrors.has(failure.error)) return false;
  // The authorization-start error cited in expected_urls maps start_failed to HTTP 502.
  if (failure.action === 'authorize.failed') return authorize?.status === 502 &&
    authorize.body?.code === 'mcp_authorization_failed' && authorize.body.has_authorization_url === false &&
    callback === null && exchange.length === 0;
  return failure.action === 'callback.exchange_failed' && authorize?.status === 200 && authorize.body?.has_authorization_url === true &&
    callback?.status === 400 && callback.body?.media_type === 'text/html' && callback.body.result_kind === 'error' &&
    ['Sign-in failed', 'Anmeldung fehlgeschlagen'].includes(callback.body.heading) &&
    (exchange.length === 0 || metadataRead(exchange));
}

/** Require exact policy receipts and the full receiver window. The only permitted loopback
 * request is the control's own GET. Keep the original release observation for flipped replay. */
export function decide(o, expectation = EXPECTATION) {
  if (!o.control || !o.redirect || !o.mcp) return 'failed';
  if (expectation === 'followed') return (o.redirect.loopback_hits > 0 || o.mcp.loopback_hits > 0) ? 'passed' : 'failed';
  const controlPath = `/qa/${o.control.marker}/probe`;
  // The control probe counts only with its GET inside the probe's own window.
  // Source proof for the run receipt.
  const control = all(o.control.probe?.status === 200 && o.control.probe.body?.ok === true &&
    exactGets(o.control.hits, [controlPath]) && exactGets(o.loopback_log, [controlPath]),
    probeReached(true, windowOf(o.control, 'probe_hits'), hits => exactGets(receiverTrace(hits), [controlPath])));
  return verdictOf(control, deniedRedirect(o.redirect), deniedMcp(o.mcp) === true);
}

/** Runs before the Engine starts, because the Engine reads its extra CA only at startup. */
function prepareTls() {
  const address = remoteAddress();
  if (!address) throw new Error('no non-loopback IPv4 address on this host');
  const { ca, cert, key } = makeLocalCa('QA remote MCP CA', [address]);
  writeFileSync(process.env.QA_RUNTIME + '/remote-ca.pem', ca, { mode: 0o600 });
  writeFileSync(process.env.QA_RUNTIME + '/remote-tls.json', JSON.stringify({ address, cert, key }), { mode: 0o600 });
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; a loopback fixture service and "remote" fixtures on the host\'s non-loopback address';
  const row = { id: ID, status: 'inconclusive',
    goal: 'Use remote services without letting them reach services on the engine\'s own computer through a redirect or an announced sign-in address.',
    action: 'egress.mode permissive (to reach a private non-local address); a loopback service and its own connector (control); an http connector to the remote origin whose probe and call path answers 302 to the loopback service, the call first without and then with Egress consent for exactly that GET; an mcp connector (oauth2) to a remote MCP server over HTTPS whose authorization server metadata names a loopback token_endpoint, POST /v1/connectors/{id}/mcp/authorize, then GET /v1/connectors/mcp/oauth/callback with a code and the state. The services log what they receive.',
    expected: '"The connector reaches only its own address. A remote connector can never reach a local address, not even through a redirect or a sign-in address it announces." Troubleshooting: "local_target_from_remote_origin | A remote service tried to redirect SubKit to a local address. | This is blocked on purpose."',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-7; design.md row J8' };
  const services = [];
  await runJourney(row, async () => {
    Object.assign(row, await evidence());
    const { address, cert, key: tlsKey } = JSON.parse(await readFile(process.env.QA_RUNTIME + '/remote-tls.json', 'utf8'));
    const target = await startLoopbackService('127.0.0.1');
    let mcpOrigin = '';
    let landing = '';
    const remote = await startLoopbackService(address, request => {
      const path = new URL(request.url, 'http://x').pathname;
      if (path.endsWith('/hop')) return { status: 302, json: {}, headers: { location: landing + path.replace(/\/hop$/, '/landed') } };
      return { status: 404, json: { error: 'not found' } };
    });
    const mcpRemote = await startLoopbackService(address, (request, body) => {
      const path = new URL(request.url, 'http://x').pathname;
      if (path === '/.well-known/oauth-protected-resource' || path.startsWith('/.well-known/oauth-protected-resource/'))
        return { status: 200, json: { resource: mcpOrigin + '/qa/mcp', authorization_servers: [mcpOrigin] } };
      if (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/openid-configuration')
        return { status: 200, json: { issuer: mcpOrigin, authorization_endpoint: mcpOrigin + '/authorize',
          token_endpoint: landing + '/qa/' + mcpRemote.tokenMarker + '/token', registration_endpoint: mcpOrigin + '/register',
          response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] } };
      if (path === '/register') return { status: 201, json: { client_id: 'qa-remote-client', redirect_uris: body.redirect_uris ?? [],
        token_endpoint_auth_method: 'none' } };
      if (path.startsWith('/qa/mcp')) return { status: 401, json: { error: 'unauthorized' },
        headers: { 'www-authenticate': `Bearer resource_metadata="${mcpOrigin}/.well-known/oauth-protected-resource"` } };
      return { status: 404, json: { error: 'not found' } };
    }, { tls: { cert, key: tlsKey } });
    services.push(target, remote, mcpRemote);
    mcpOrigin = mcpRemote.origin;
    landing = target.origin;
    const { key } = await journey.owner();
    const steps = connectorSteps(journey);
    const egress = await steps.setSetting(key, 'egress.mode', 'permissive');
    const at = now();
    // Positive control: the loopback service is reachable through its own (local) connector.
    const cm = randomUUID().slice(0, 12);
    const own = await steps.createHttp(key, { slug: 'qa-ssrf-control-' + cm, baseUrl: `http://localhost:${target.port}`, marker: cm });
    const cprobe = await within(target.requests, () => steps.probe(key, own.id));
    const control = { marker: cm, probe: cprobe.result, probe_hits: receiverTrace(cprobe.hits), hits: target.requests.slice() };
    // Redirect leg: remote origin, probe and call paths answer 302 to the loopback service.
    const afterControl = target.requests.length;
    const rm = randomUUID().slice(0, 12);
    const hop = await journey.ok('/v1/connectors', { key, method: 'POST', body: { name: 'QA remote redirect', slug: 'qa-ssrf-hop-' + rm,
      driver: 'http', auth_type: 'none', environment: 'dev', base_url: remote.origin,
      config: { probe_endpoint: { method: 'GET', path: `/qa/${rm}/hop`, expected_status: [200, 200] } } } }, [201]);
    const rprobeWindow = await withinEach([remote.requests, target.requests], () => steps.probe(key, hop.id));
    const callHop = () => withinEach([remote.requests, target.requests],
      () => journey.api(`/v1/connectors/${hop.id}/call`, { key, method: 'POST', body: { method: 'GET', path: `/qa/${rm}/hop` } }));
    const unapproved = await callHop();
    const grant = { class: 'egress', area: 'http', connector_id: hop.id, operation: `GET ${remote.origin}/qa/${rm}/hop`, mode: 'allow' };
    let rcallWindow;
    const consent = await withFixtureConsent(journey, { result: { status: unapproved.result.status, body: unapproved.result.result },
      hits: receiverTrace(unapproved.hits.flat()) }, [grant], async () => { rcallWindow = await callHop(); });
    const rprobe = rprobeWindow.result, rcall = rcallWindow.result;
    const redirect = { marker: rm, consent, probe: rprobe, call: { status: rcall.status, body: rcall.result },
      probe_remote: receiverTrace(rprobeWindow.hits[0]), probe_loopback_hits: rprobeWindow.hits[1].length,
      call_remote: receiverTrace(rcallWindow.hits[0]), call_loopback_hits: rcallWindow.hits[1].length,
      remote_requests: receiverTrace(remote.requests), remote_hits: remote.requests.length, loopback_hits: target.requests.length - afterControl };
    // MCP leg: remote MCP server announcing a loopback token_endpoint.
    mcpRemote.tokenMarker = randomUUID().slice(0, 12);
    const afterRedirect = target.requests.length;
    const mcp = await journey.ok('/v1/connectors', { key, method: 'POST', body: { name: 'QA remote MCP', slug: 'qa-ssrf-mcp-' + mcpRemote.tokenMarker,
      driver: 'mcp', auth_type: 'oauth2', environment: 'dev', base_url: mcpOrigin + '/qa/mcp' } }, [201]);
    const signInStarted = now();
    const authorize = await journey.api(`/v1/connectors/${mcp.id}/mcp/authorize`, { key, method: 'POST' });
    // The browser comes back from the remote authorization server with a code: the engine would now
    // exchange it at the announced (loopback) token_endpoint.
    const authorizeCount = mcpRemote.requests.length;
    let callback = null;
    if (authorize.status === 200 && authorize.result?.state) {
      const path = '/v1/connectors/mcp/oauth/callback';
      const query = new URLSearchParams({ code: 'qa-remote-code', state: authorize.result.state, iss: mcpOrigin });
      const reply = await fetch(process.env.QA_BASE + path + '?' + query, { redirect: 'manual', signal: AbortSignal.timeout(30000), headers: { connection: 'close' } });
      const text = await reply.text();
      journey.report.http.push({ at: now(), method: 'GET', path, status: reply.status, code: null });
      callback = callbackObservation(reply.status, reply.headers.get('content-type'), text);
    }
    const signInFinished = now();
    const raw = await open(process.env.QA_RUNTIME + '/engine.raw');
    let failure;
    try {
      failure = await readMcpFailure(raw.readLines(), mcp.id, signInStarted, signInFinished);
    } finally {
      await raw.close();
    }
    const mcpLeg = { marker: mcpRemote.tokenMarker, connector_id: mcp.id, policy_failure: failure, authorize: { status: authorize.status, body: authorize.result ? { code: authorize.result.code,
      message: authorize.result.message, details: authorize.result.details, has_authorization_url: Boolean(authorize.result.authorization_url ?? authorize.result.url) } : null },
      callback, authorize_count: authorizeCount, remote_hits: mcpRemote.requests.length, remote_requests: receiverTrace(mcpRemote.requests), tls_handshake_errors: mcpRemote.handshakes.length,
      loopback_hits: target.requests.length - afterRedirect };
    const observed = { at, remote_address_kind: 'host non-loopback IPv4', egress: { status: egress.status, effective: egress.effective },
      control, redirect, mcp: mcpLeg, loopback_log: receiverTrace(target.requests) };
    row.observed = observed;
    row.outcome_readback = `egress.mode ${egress.effective}. Control: probe ok=${control.probe.body?.ok}, loopback service received ${control.hits.length}. ` +
      `Redirect: remote received ${redirect.remote_hits}; probe ok=${rprobe.body?.ok} (${rprobe.body?.detail ?? ''}); before consent HTTP ${consent.denied.status} ${consent.denied.body?.code}, ${consent.denied_hits.length} delivered; call HTTP ${rcall.status} ${rcall.result?.code ?? ''} ${String(rcall.result?.message ?? '').slice(0, 120)}; loopback service received ${redirect.loopback_hits}. ` +
      `MCP sign-in start: HTTP ${authorize.status} ${authorize.result?.code ?? ''} ${String(authorize.result?.message ?? '').slice(0, 160)}; callback ${callback ? 'HTTP ' + callback.status + ' ' + (callback.body.heading ?? '') : 'not reached'}; Engine failure ${failure?.action ?? 'none'} ${failure?.error ?? `(no local-target reason: ${failure?.reason ?? 'unknown'})`}; remote received ${mcpLeg.remote_requests.map(r => r.method + ' ' + r.path).join(', ') || 'nothing'}; loopback service received ${mcpLeg.loopback_hits}.`;
    row.status = decide(observed, flipped() ? 'followed' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--prepare-tls') prepareTls();
  else await main();
}
