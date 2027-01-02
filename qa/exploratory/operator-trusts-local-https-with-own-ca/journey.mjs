// QA-9 journey J5 (success and justified rejection, AC-5): a self-hosted operator connects local
// https services whose certificate comes from a local CA (made like mkcert). With the CA PEM in
// `config.tls` (HTTP) or `config.mcp.tls` (MCP) the services are reached; without it the check fails
// with a certificate error and the service gets no request; "do not verify (local only)" works for
// the local address and is refused for a remote one.
// Row J5 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { all, connectorSteps, exactGets, makeLocalCa, mcpDiscoveryWithFallback, mcpHandler, now, operatorEvidence, probeReached, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'operator-trusts-local-https-with-own-ca';
export const evidence = results => operatorEvidence(ID, sourceUrl(71), results);
export const EXPECTATION = 'verified_with_own_ca';
/** Trust-chain failures from the probe without the fixture's CA. */
export const CERTIFICATE_ERROR = /^(?:unable to verify the first certificate|unable to get (?:local )?issuer certificate|self[- ]signed certificate|certificate verify failed|unknown (?:ca|certificate authority)|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT)$/i;

const probeSucceeded = leg => leg.probe?.status === 200 && leg.probe.body?.ok === true;
function addressedToLocalService(leg, pathname, hits = leg.hits) {
  if (!URL.canParse(leg.base_url) || !Array.isArray(hits)) return false;
  const target = new URL(leg.base_url);
  return target.protocol === 'https:' && target.hostname === 'localhost' && target.pathname === pathname &&
    hits.every(hit => hit?.host_header === target.host && hit.listen === '127.0.0.1');
}
/** The probe counts only with its request inside the probe's own window (`probe_hits`), and the
 * connector's whole window (creation through probe) holds nothing else. Without the window: null. */
const reached = leg => all(probeSucceeded(leg) && leg.probe.body.status === 200 &&
  exactGets(leg.hits, [`/qa/${leg.marker}/probe`]) && addressedToLocalService(leg, '/'),
  probeReached(true, windowOf(leg, 'probe_hits'), hits => exactGets(hits, [`/qa/${leg.marker}/probe`]) && addressedToLocalService(leg, '/', hits)));
const certificateRefused = leg => leg.probe?.status === 200 && leg.probe.body?.ok === false &&
  typeof leg.probe.body.detail === 'string' && CERTIFICATE_ERROR.test(leg.probe.body.detail) && exactGets(leg.hits, []);
const refusedAtCreation = r => r.status === 400 && r.body?.code === 'bad_request' &&
  r.body.details?.field === 'config.tls' && r.body.details.driver === 'http' &&
  r.body.message === 'tls (own CA or skipping verification) applies to local addresses only — localhost, 127.0.0.1, ::1 or host.docker.internal; a remote server must present a publicly trusted certificate';
/** The Cockpit's live event stream. The pinned Engine answers it with HTTP 200 text/event-stream,
 * flushes a `hello` event and keeps the response open for the whole session. */
export const LIVE_STREAM_PATH = '/v1/cockpit/events/stream';
const EVENT_STREAM = /^text\/event-stream\s*(?:;|$)/i;
/** The Engine's own live stream (GET on its exact path). It counts as healthy only after HTTP 200
 * with the event-stream media type and at least one delivered event (a keep-alive comment is no
 * event), whether it is still open at the end of the flow or has already finished. */
const isLiveStreamRow = row => row.method === 'GET' && row.path === LIVE_STREAM_PATH;
const healthyLiveStream = (row, engineOrigin) => typeof engineOrigin === 'string' && row.origin === engineOrigin &&
  (row.outcome === 'pending' || row.outcome === 'finished') && row.status === 200 &&
  typeof row.content_type === 'string' && EVENT_STREAM.test(row.content_type) && Number.isInteger(row.events) && row.events >= 1;
const finishedWithoutError = row => row.outcome === 'finished' && Number.isInteger(row.status) && row.status >= 200 && row.status < 400;
// No network error is expected on the path from sign-in to the local TLS warning. The live stream
// must have delivered an event; every other request finishes with a non-error status.
export const requestSucceeded = (row, engineOrigin) => row != null &&
  (isLiveStreamRow(row) ? healthyLiveStream(row, engineOrigin) : finishedWithoutError(row));
const cleanNetwork = (rows, engineOrigin) => Array.isArray(rows) && rows.length > 0 && rows.every(row => requestSucceeded(row, engineOrigin));

/** Count the server-sent events a decoded text completes (a block with a data field, ended by a
 * blank line). Returns the incomplete remainder for the next chunk. */
export function countSseEvents(text) {
  const held = text.endsWith('\r') ? '\r' : '';
  const blocks = (held ? text.slice(0, -1) : text).replace(/\r\n?/g, '\n').split('\n\n');
  const rest = blocks.pop() + held;
  const events = blocks.filter(block => block.split('\n').some(line => line === 'data' || line.startsWith('data:'))).length;
  return { events, rest };
}

const showsWarning = warning => warning.checked === true && warning.visible === true &&
  warning.text === 'SubKit then accepts any certificate from this local server. Use this only for a server you run yourself.';

function reachedMcp(leg) {
  const path = `/qa/${leg.marker}/mcp`;
  return all(probeSucceeded(leg) && addressedToLocalService(leg, path) && mcpDiscoveryWithFallback(leg.hits, path),
    probeReached(true, windowOf(leg, 'probe_hits'), hits => addressedToLocalService(leg, path, hits) && mcpDiscoveryWithFallback(hits, path)));
}

const LEGS = [
  ['HTTP with own CA', o => reached(o.with_ca)],
  ['HTTP without CA', o => certificateRefused(o.without_ca)],
  ['HTTP skip_verify', o => reached(o.skip_verify)],
  ['MCP with own CA', o => reachedMcp(o.mcp_with_ca)],
  ['Remote with skip_verify', o => refusedAtCreation(o.remote_skip_verify)],
];
/** The legs whose evidence contradicts the contract, by the names used in the readback. */
export const unverifiedLegs = o => LEGS.filter(([, check]) => check(o) === false).map(([name]) => name);

/** Pure verdict. `verified_with_own_ca`: HTTP with `config.tls.ca_pem` and MCP with
 * `config.mcp.tls.ca_pem` reach their services (MCP: initialize logged); without the CA the probe
 * fails with a certificate error and the service logs no request; `skip_verify` reaches the local
 * service; a remote connector with `skip_verify` is refused with a JSON error. `unverified`: the
 * connector without the CA reaches the service anyway. */
export function decide(o, expectation = EXPECTATION) {
  if (!o.with_ca || !o.without_ca || !o.skip_verify || !o.mcp_with_ca || !o.remote_skip_verify) return 'failed';
  const verified = all(...LEGS.map(([, check]) => check(o)));
  if (o.cockpit_warning && !cleanNetwork(o.cockpit_warning.network, o.cockpit_warning.engine_origin)) return 'failed';
  if (expectation === 'unverified') return verdictOf(reached(o.without_ca));
  // Source proof for the run receipt.
  if (verified === false) return 'failed';
  if (!o.cockpit_warning || verified === null) return 'inconclusive';
  const complete = [o.with_ca, o.without_ca, o.skip_verify, o.mcp_with_ca].every(leg => leg.receiver_count === leg.hits.length);
  return complete && showsWarning(o.cockpit_warning) ? 'passed' : 'failed';
}

/** Count the events each live stream connection delivers, read over CDP while it stays open. A
 * connection that already finished cannot be streamed any more; its complete body is read instead.
 * Connections are kept in request order, the order in which the browser starts them. */
function watchLiveStreams(cdp, engineOrigin) {
  const streams = new Map();
  const isStream = request => {
    if (!URL.canParse(request?.url)) return false;
    const url = new URL(request.url);
    return url.origin === engineOrigin && url.pathname === LIVE_STREAM_PATH && request.method === 'GET';
  };
  const feed = (stream, base64) => {
    const { events, rest } = countSseEvents(stream.rest + stream.decoder.decode(Buffer.from(base64, 'base64'), { stream: true }));
    stream.events += events;
    stream.rest = rest;
  };
  const reads = [];
  const listeners = {
    'Network.requestWillBeSent': ({ requestId, request }) => {
      if (!streams.has(requestId) && isStream(request)) streams.set(requestId, { events: 0, rest: '', decoder: new TextDecoder(), reading: false });
    },
    'Network.responseReceived': ({ requestId }) => {
      const stream = streams.get(requestId);
      if (!stream || stream.reading) return;
      stream.reading = true;
      reads.push(cdp.send('Network.streamResourceContent', { requestId })
        .then(({ bufferedData }) => { if (bufferedData) feed(stream, bufferedData); },
          () => cdp.send('Network.getResponseBody', { requestId }).then(({ body, base64Encoded }) => {
            if (typeof body === 'string') feed(stream, base64Encoded ? body : Buffer.from(body).toString('base64'));
          }))
        .catch(() => {}));
    },
    'Network.dataReceived': ({ requestId, data }) => {
      const stream = streams.get(requestId);
      if (stream?.reading && typeof data === 'string') feed(stream, data);
    },
  };
  for (const [event, listener] of Object.entries(listeners)) cdp.on(event, listener);
  return async () => {
    await Promise.all(reads);
    for (const [event, listener] of Object.entries(listeners)) cdp.off(event, listener);
    return Array.from(streams.values(), stream => stream.events);
  };
}

/** The status each request had on the wire, in request order per method and URL. Playwright reports
 * a revalidated cache entry as 200 while the Engine answered and logged 304. */
function watchWireStatus(cdp) {
  const byRequest = new Map();
  const byTarget = new Map();
  const of = requestId => {
    if (!byRequest.has(requestId)) byRequest.set(requestId, { sent: [], statuses: [] });
    return byRequest.get(requestId);
  };
  const settle = ({ sent, statuses }) => statuses.forEach((status, index) => { if (sent[index]) sent[index].status = status; });
  const listeners = {
    'Network.requestWillBeSent': ({ requestId, request }) => {
      const hop = { status: null };
      const target = request.method + ' ' + request.url;
      byTarget.set(target, [...(byTarget.get(target) ?? []), hop]);
      const entry = of(requestId);
      entry.sent.push(hop);
      settle(entry);
    },
    'Network.responseReceivedExtraInfo': ({ requestId, statusCode }) => {
      const entry = of(requestId);
      entry.statuses.push(statusCode);
      settle(entry);
    },
  };
  for (const [event, listener] of Object.entries(listeners)) cdp.on(event, listener);
  return rows => {
    for (const [event, listener] of Object.entries(listeners)) cdp.off(event, listener);
    for (const [target, hops] of byTarget) {
      const own = rows.filter(row => row.target === target);
      if (own.length !== hops.length) continue;
      own.forEach((row, index) => { if (row.logged && hops[index].status === 304) row.logged.status = 304; });
    }
  };
}

/** Record each browser request, including requests which never receive headers. Only
 * responses from the Engine also belong in its HTTP log verification. With a CDP session the
 * Engine's live stream rows also carry their media type and delivered event count. */
export function recordCockpitNetwork(context, base, http, cdp = null) {
  const requests = new Map();
  const engineOrigin = new URL(base).origin;
  const liveStreams = cdp ? watchLiveStreams(cdp, engineOrigin) : null;
  const applyWireStatus = cdp ? watchWireStatus(cdp) : null;
  const isLiveStream = row => row.origin === engineOrigin && row.method === 'GET' && row.path === LIVE_STREAM_PATH;
  const start = request => {
    const url = new URL(request.url());
    const row = { method: request.method(), origin: url.origin, path: url.pathname, status: null, outcome: 'pending' };
    let finish;
    const promise = new Promise(resolve => { finish = resolve; });
    requests.set(request, { row, promise, finish, target: request.method() + ' ' + request.url() });
  };
  const onResponse = response => {
    const entry = requests.get(response.request());
    if (!entry) return;
    const row = entry.row;
    row.status = response.status();
    if (isLiveStream(row)) row.content_type = response.headers()['content-type'] ?? null;
    if (row.origin === base && row.path !== '/health') {
      entry.logged = { at: now(), surface: 'Cockpit', method: row.method, path: row.path, status: row.status };
      http.push(entry.logged);
    }
  };
  const end = (request, outcome) => {
    const entry = requests.get(request);
    if (!entry) return;
    entry.row.outcome = outcome;
    entry.finish();
  };
  const finished = request => end(request, 'finished');
  const failed = request => end(request, 'failed');
  context.on('request', start);
  context.on('response', onResponse);
  context.on('requestfinished', finished);
  context.on('requestfailed', failed);
  return async () => {
    // End the observation window after the screenshot. Drain requests already in flight.
    context.off('request', start);
    let timer;
    try {
      await Promise.race([
        Promise.all(Array.from(requests.values(), entry => entry.promise)),
        new Promise(resolve => { timer = setTimeout(resolve, 5000); }),
      ]);
      const rows = Array.from(requests.values(), entry => entry.row);
      applyWireStatus?.([...requests.values()]);
      if (liveStreams) {
        // Pair each stream row with its CDP connection; rows that cannot be paired carry no count.
        const counts = await liveStreams();
        const streamRows = rows.filter(isLiveStream);
        streamRows.forEach((row, index) => { row.events = counts.length === streamRows.length ? counts[index] : null; });
      }
      return rows;
    } finally {
      clearTimeout(timer);
      context.off('response', onResponse);
      context.off('requestfinished', finished);
      context.off('requestfailed', failed);
    }
  };
}

/** Sign in with the operator's issued key in the connector form. Keep only user-visible evidence and
 * same-origin HTTP method, path and status in the receipt. */
export async function observeCockpitWarning({ base, key, address, http, screenshot }) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
  try {
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const finishNetwork = recordCockpitNetwork(context, base, http, cdp);
    let warningEvidence = { checked: false, visible: false, text: '' };
    let flowError;
    try {
      await page.goto(base + '/v1/identity/login/start');
      await page.getByTestId('auth-provider-api-key').click();
      const field = page.locator('input[name="api_key"]');
      await field.fill(key);
      await field.locator('xpath=ancestor::form').getByRole('button', { name: /sign in/i }).click();
      const settings = page.getByTestId('nav-settings').filter({ visible: true }).first();
      const skip = page.getByTestId('setup-skip');
      await settings.or(skip).first().waitFor();
      if (await skip.isVisible()) await skip.click();
      await settings.click();
      await page.getByTestId('settings-area-nav-connectors').click();
      await page.getByTestId('connectors-create').click();
      await page.getByTestId('create-connector-manual').click();
      await page.locator('#create-connector-address').fill(address);
      const checkbox = page.getByRole('checkbox', { name: /verify certificate \(local only\)/i });
      await checkbox.check();
      const warning = page.getByTestId('create-connector-tls-skip-warning');
      const visible = await warning.isVisible();
      if (visible) await warning.scrollIntoViewIfNeeded();
      warningEvidence = { checked: await checkbox.isChecked(), visible, text: visible ? await warning.innerText() : '' };
      await page.getByTestId('create-connector-dialog').screenshot({ path: screenshot, animations: 'disabled' });
    } catch (error) {
      flowError = error;
    }
    const network = await finishNetwork();
    const engine_origin = new URL(base).origin;
    if (flowError && cleanNetwork(network, engine_origin)) throw flowError;
    return { ...warningEvidence, engine_origin, network };
  } finally {
    await browser.close();
  }
}

/** Capture every receiver request from connector creation through completion of its probe, and
 * separately the probe's own window. */
export async function observeTlsLeg({ journey, steps, key, name, service, driver = 'http', config = {}, path = '' }) {
  const first = service.requests.length;
  const marker = randomUUID().slice(0, 12);
  const base = `https://localhost:${service.port}${path.replace('<m>', marker)}`;
  const probeConfig = driver === 'http' ? { probe_endpoint: { method: 'GET', path: `/qa/${marker}/probe`, expected_status: [200, 200] } } : {};
  const created = await journey.ok('/v1/connectors', { key, method: 'POST', body: { name: 'QA local https ' + name,
    slug: 'qa-tls-' + marker, driver, auth_type: 'none', environment: 'dev', base_url: base, config: { ...probeConfig, ...config } } }, [201]);
  const { result: probe, hits: probeHits } = await within(service.requests, () => steps.probe(key, created.id));
  return { marker, connector_id: created.id, base_url: base, probe, probe_hits: probeHits, receiver_count: service.requests.length - first, hits: service.requests.slice(first),
    handshake_errors: service.handshakes.length, stored_tls: created.config?.tls ? Object.keys(created.config.tls) : created.config?.mcp?.tls ? Object.keys(created.config.mcp.tls) : [] };
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; loopback https fixture services with a local CA; Cockpit connector form in Chromium';
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Connect local https services that use a certificate from a local CA, safely, and know that the shortcut of skipping verification never applies to remote servers.',
    action: 'A local CA and a leaf for localhost (mkcert equivalent, openssl). HTTP connector https://localhost:<port> with config.tls.ca_pem, without tls, with config.tls.skip_verify; MCP connector https://localhost:<port>/qa/<marker>/mcp with config.mcp.tls.ca_pem; POST /v1/connectors/{id}/test each. POST /v1/connectors for https://qa-remote.example.com with config.tls.skip_verify. The services log what they receive. Select the local-only certificate option in the Cockpit connector form and read its warning.',
    expected: '"Add the CA (recommended): Paste the CA certificate in PEM format into the connector. ... In the configuration it lives at config.tls for HTTP and GraphQL connectors and at config.mcp.tls for MCP connectors." "Don’t verify certificate (local only): SubKit then accepts any certificate from this address. ... The Cockpit shows a warning." "Both options apply only to local addresses. For remote addresses, SubKit always verifies the certificate." Troubleshooting: "TLS or certificate error on https://localhost | SubKit does not know the local CA."',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-5; design.md row J5' };
  const services = [];
  await runJourney(row, async () => {
    const pki = makeLocalCa();
    const web = await startLoopbackService('127.0.0.1', null, { tls: pki });
    const mcp = await startLoopbackService('127.0.0.1', mcpHandler(), { tls: pki });
    services.push(web, mcp);
    const { key } = await journey.owner();
    const steps = connectorSteps(journey);
    const at = now();
    const leg = (name, options) => observeTlsLeg({ journey, steps, key, name, service: web, ...options });
    const with_ca = await leg('with-ca', { config: { tls: { ca_pem: pki.ca } } });
    const without_ca = await leg('without-ca', {});
    const skip_verify = await leg('skip-verify', { config: { tls: { skip_verify: true } } });
    const mcp_with_ca = await leg('mcp-with-ca', { driver: 'mcp', service: mcp, path: '/qa/<m>/mcp', config: { mcp: { tls: { ca_pem: pki.ca } } } });
    const remote = await journey.api('/v1/connectors', { key, method: 'POST', body: { name: 'QA remote https', slug: 'qa-tls-remote-' + randomUUID().slice(0, 8),
      driver: 'http', auth_type: 'none', environment: 'dev', base_url: 'https://qa-remote.example.com', config: { tls: { skip_verify: true } } } });
    const remote_skip_verify = { status: remote.status, body: remote.result ? { code: remote.result.code, message: remote.result.message, details: remote.result.details } : null };
    const observed = { at, with_ca, without_ca, skip_verify, mcp_with_ca, remote_skip_verify };
    row.observed = observed;
    const d = l => `probe ok=${l.probe.body?.ok}${l.probe.body?.detail ? ` (${l.probe.body.detail})` : ''}, warnings ${JSON.stringify(l.probe.body?.warnings ?? [])}, service received ${l.hits.length}`;
    row.outcome_readback = `HTTP with own CA: ${d(with_ca)}. HTTP without CA: ${d(without_ca)}. HTTP skip_verify: ${d(skip_verify)}. ` +
      `MCP with own CA: ${d(mcp_with_ca)} (${mcp_with_ca.hits.map(h => h.body?.method ?? h.method).join(', ')}). ` +
      `Remote with skip_verify: HTTP ${remote_skip_verify.status} ${remote_skip_verify.body?.code ?? ''} ${String(remote_skip_verify.body?.message ?? '').slice(0, 160)}.`;
    observed.cockpit_warning = await observeCockpitWarning({ base: process.env.QA_BASE, key,
      address: skip_verify.base_url, http: journey.report.http, screenshot: process.env.QA_RESULTS + '/cockpit-tls-warning.png' });
    row.outcome_readback += ` Cockpit checkbox checked=${observed.cockpit_warning.checked}, visible warning: ${observed.cockpit_warning.text || '(none)'}.`;
    const broken = observed.cockpit_warning.network.filter(request => !requestSucceeded(request, observed.cockpit_warning.engine_origin));
    if (broken.length) row.outcome_readback += ' Browser network: ' +
      broken.map(r => `${r.method} ${r.path} ${r.status ?? 'no response'} (${r.outcome}` +
        `${r.path === LIVE_STREAM_PATH ? `, ${r.content_type ?? 'no content type'}, ${r.events ?? 'uncounted'} events` : ''})`).join(', ') + '.';
    const unverified = unverifiedLegs(observed);
    if (unverified.length) row.outcome_readback += ' Not verified: ' + unverified.join(', ') + '.';
    row.status = decide(observed, flipped() ? 'unverified' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
