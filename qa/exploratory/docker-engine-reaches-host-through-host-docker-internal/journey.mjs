// QA-9 journey J10 (success or documented hint, AC-4): a self-hosted operator runs the engine in Docker
// (the release's Compose stack, which maps host.docker.internal to the host gateway) and connects an
// HTTP service on their computer through http://host.docker.internal:<port>.
// Leg "bridge": the service listens on the Docker bridge address of the host (chapter line 124: "On
// Linux, the service must listen on 0.0.0.0 or on the Docker bridge"); the check and a call succeed and
// the service's own log shows both requests addressed to host.docker.internal. An unreachable bridge
// instead needs the documented Docker instruction and an empty receiver window.
// Leg "loopback-only": a second service listens only on 127.0.0.1, so the host is not reachable from
// the container; the check fails with the documented symptom ("Connection refused") and that service
// receives nothing.
// Runner: hosted Linux bulk runner with Docker only (journeys.yml); a factory job cannot run it.
// Row J10 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { consentVerified, withFixtureConsent } from '../../lib/functional-connector-consent.mjs';
import { all, connectorSteps, exactGets, now, operatorEvidence, probeReached, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'docker-engine-reaches-host-through-host-docker-internal';
export const evidence = results => operatorEvidence(ID, sourceUrl(124), results);
export const EXPECTATION = 'reached';
export const LEGS = ['bridge', 'loopback-only'];
export const HOST = 'host.docker.internal';

/** The documented answer when the host is not reachable from the container (chapter line 124: symptom
 * "Connection refused", fix "listen on 0.0.0.0 or on the Docker bridge"). The connector's own address
 * (host.docker.internal) is not a hint: an error may simply echo it. */
export function dockerHint(message, destinations = []) {
  if (typeof message !== 'string') return false;
  const text = message.trim();
  const fullHint = 'Use http://host.docker.internal:8931. On Linux, the service must listen on 0.0.0.0 or on the Docker bridge, not only on 127.0.0.1.';
  if (text === fullHint) return true;
  const instruction = /^(?:On Linux, the service must listen|Listen) on 0\.0\.0\.0 or on the Docker bridge(?:, not only on 127\.0\.0\.1)?\.?$/i;
  if (instruction.test(text)) return true;
  const peer = /^(?:connect )?(?:ECONNREFUSED|connection refused) ([\w.-]+:\d+)$/i.exec(text);
  return Boolean(peer && destinations.includes(peer[1]));
}

function upstreamRefused(leg, gateway) {
  const { probe, call } = leg;
  const upstreamError = (call?.status === 422 && call.body?.code === 'unprocessable_entity') ||
    (call?.status === 502 && call.body?.code === 'upstream_unreachable');
  if (probe?.status !== 200 || probe.body?.ok !== false || !upstreamError || !URL.canParse(leg.base_url)) return false;
  const target = new URL(leg.base_url);
  if (target.hostname !== HOST) return false;
  const destinations = [target.host, gateway + ':' + target.port];
  const probeHint = dockerHint(probe.body.detail, destinations);
  const callHint = dockerHint(call.body.message, destinations);
  // One operation may report just the documented symptom if the other identifies the destination.
  const symptom = text => typeof text === 'string' && text.toLowerCase() === 'connection refused';
  return (probeHint && callHint) || (probeHint && symptom(call.body.message)) ||
    (callHint && symptom(probe.body.detail));
}

/** The bridge probe counts only with its GET inside the probe's own window, the call only inside the
 * call's window, both addressed to host.docker.internal. Without windows: null (inconclusive). */
function reached(leg, gateway) {
  if (!URL.canParse(leg.base_url)) return false;
  const target = new URL(leg.base_url);
  const addressed = hits => hits.every(hit => hit.host_header === target.host && hit.listen === gateway);
  return all(target.hostname === HOST && leg.listen === gateway,
    probeReached(leg.probe?.status === 200 && leg.probe.body?.ok === true, windowOf(leg, 'probe_hits'),
      hits => exactGets(hits, [`/qa/${leg.marker}/probe`]) && addressed(hits)),
    leg.call?.status === 200 && leg.call.body?.status === 200 && leg.call.body.body?.service === gateway,
    windowOf(leg, 'call_hits') && exactGets(leg.call_hits, [`/qa/${leg.marker}/call`]) && addressed(leg.call_hits),
    exactGets(leg.hits, [`/qa/${leg.marker}/probe`, `/qa/${leg.marker}/call`]) && addressed(leg.hits));
}
const notReached = l => l.probe?.body?.ok !== true && l.call?.body?.body?.service === undefined && exactGets(l.hits, []);

/** A reachable bridge and an unreachable bridge with Docker advice both satisfy AC-4.
 * The flipped control needs a refused bridge with no such advice. */
export function decide(o, expectation = EXPECTATION) {
  if (!Array.isArray(o.legs) || o.legs.length !== LEGS.length) return 'failed';
  const bridge = o.legs.find(l => l?.leg === 'bridge');
  const loopback = o.legs.find(l => l?.leg === 'loopback-only');
  if (!bridge || loopback?.listen !== '127.0.0.1' || !notReached(loopback) || !upstreamRefused(loopback, o.gateway)) return 'failed';
  if (!o.gateway || bridge.listen !== o.gateway) return 'failed';
  const consent = all(...o.legs.map(l => consentVerified(l.consent)));
  if (consent !== true) return verdictOf(consent);
  const refused = notReached(bridge) && upstreamRefused(bridge, o.gateway);
  const hint = refused && (dockerHint(bridge.probe.body.detail) || dockerHint(bridge.call.body.message));
  // Source proof for the run receipt.
  if (expectation === 'blocked') return refused && !hint ? 'passed' : 'failed';
  return hint ? 'passed' : verdictOf(reached(bridge, o.gateway));
}

/** Browser setup creates the synthetic administrator session used for explicit scoped consent. */
export async function bootstrapOwner(journey) {
  const boot = await journey.api('/v1/setup/browser', { method: 'POST', body: {
    token: process.env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'qa-docker-operator@example.test',
    admin_password: randomUUID(), export_master_key: false,
    tenant_name: 'QA Docker operator', llm_provider: 'mock', llm_api_key: 'mock' } });
  assert.equal(boot.status, 200, 'browser setup');
  const cookie = boot.response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  assert.ok(cookie.includes('subkit_session='), 'owner session');
  const headers = { cookie, origin: process.env.QA_BASE };
  const bootstrap = await journey.ok('/v1/cockpit/bootstrap', { headers });
  headers['x-subkit-csrf'] = bootstrap.csrf_token;
  assert.ok(headers['x-subkit-csrf'], 'session CSRF token');
  const session = {
    prefix: () => '',
    api: (path, options = {}) => journey.api(path, { ...options, session: false, headers }),
    ok: (path, options = {}, expected) => journey.ok(path, { ...options, session: false, headers }, expected),
  };
  const me = await session.ok('/v1/identity/whoami');
  const key = (await session.ok('/v1/identity/api-keys', { method: 'POST', body: {
    name: 'QA Docker operator', owner_kind: 'user', owner_id: me.id } }, [201])).plaintext_key;
  return { key, session };
}

export async function approvedCall(session, steps, key, connectorId, marker, baseUrl, requests) {
  const denied = await within(requests, () => steps.call(key, connectorId, marker));
  const grant = { class: 'egress', area: 'http', connector_id: connectorId,
    operation: `GET ${baseUrl}/qa/${marker}/call`, mode: 'allow' };
  let call;
  const consent = await withFixtureConsent(session, denied, [grant], async () => {
    call = await within(requests, () => steps.call(key, connectorId, marker));
  });
  return { call, consent };
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API of the pinned Engine image in Docker (release Compose stack); fixture services on the Docker host';
  const gateway = process.env.QA_DOCKER_HOST_GATEWAY;
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Connect an HTTP service that runs on the computer next to the Docker engine through host.docker.internal, and learn what to change when the service is not reachable from the container.',
    action: `Engine from the release Compose stack. Two services on the host: one on the Docker bridge address (${gateway}), one only on 127.0.0.1. For each: verify Egress denial without receiver traffic, explicitly allow only the marked GET using the administrator browser session, retry, and remove only that grant. POST /v1/connectors (driver http, auth_type none, base_url http://host.docker.internal:<port>), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/call (GET a marked path). The services log the requests they receive.`,
    expected: '"Engine in Docker on your computer | Yes, through http://host.docker.internal:8931". Troubleshooting: "“Connection refused” with localhost while the engine runs in Docker | Inside the container, localhost is the engine itself. | Use http://host.docker.internal:8931. On Linux, the service must listen on 0.0.0.0 or on the Docker bridge, not only on 127.0.0.1."',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-4; design.md row J10; when-subkit-asks.en.md Full connector responses to external clients; commit 0511484e3 (#1366)' };
  const services = [];
  await runJourney(row, async () => {
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(gateway ?? '')) throw new Error('QA_DOCKER_HOST_GATEWAY is not set: this journey needs the Docker launcher');
    services.push({ leg: 'bridge', listen: gateway, service: await startLoopbackService(gateway) });
    services.push({ leg: 'loopback-only', listen: '127.0.0.1', service: await startLoopbackService('127.0.0.1') });
    const { key, session } = await bootstrapOwner(journey);
    const steps = connectorSteps(journey);
    const at = now();
    const legs = [];
    for (const s of services) {
      const marker = randomUUID().slice(0, 12);
      const baseUrl = `http://${HOST}:${s.service.port}`;
      const connector = await steps.createHttp(key, { slug: 'qa-docker-' + marker, baseUrl, marker });
      const probe = await within(s.service.requests, () => steps.probe(key, connector.id));
      const { call, consent } = await approvedCall(session, steps, key, connector.id, marker, baseUrl, s.service.requests);
      legs.push({ consent, leg: s.leg, listen: s.listen, base_url: baseUrl, marker, connector_id: connector.id, probe: probe.result, probe_hits: probe.hits,
        call: { status: call.result.status, body: call.result.body }, call_hits: call.hits, hits: s.service.requests });
    }
    const observed = { at, gateway, legs };
    row.observed = observed;
    row.outcome_readback = legs.map(l => `${l.leg} (${l.listen}): probe HTTP ${l.probe.status} ok=${l.probe.body?.ok}` +
      (l.probe.body?.detail ? ` (${l.probe.body.detail})` : '') + `; call HTTP ${l.call.status} upstream ${l.call.body?.status ?? l.call.body?.code}` +
      `; service log ${l.hits.map(h => h.method + ' ' + h.path.split('/').pop() + ' Host ' + h.host_header).join(', ') || 'empty'}`).join('. ') + '.';
    row.status = decide(observed, flipped() ? 'blocked' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.service.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
