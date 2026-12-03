// QA-9 journey J1 (success, AC-1 HTTP): a self-hosted operator connects an HTTP service that runs on
// the same computer under each loopback address form (localhost, 127.0.0.2, [::1]) without sign-in.
// The connection check and a call succeed, and the service's own request log shows both requests.
// Row J1 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { all, connectorSteps, exactGets, hitsFor, now, operatorEvidence, probeReached, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'operator-reaches-local-http-service-on-every-loopback-address';
export const evidence = results => operatorEvidence(ID, sourceUrl(12), results);
export const EXPECTATION = 'reached';
/** The three address forms of the chapter ("Which addresses count as local") and where the service listens. */
export const TARGETS = [
  { address: 'localhost', listen: '127.0.0.1' },
  { address: '127.0.0.2', listen: '127.0.0.2' },
  { address: '[::1]', listen: '::1' },
];

const ownGets = (t, hits, path) => exactGets(hits, [path]) && hits.every(h => h.listen === t.listen);
/** The probe counts only with the GET of the saved probe path inside the probe's own window; the call
 * only with the GET of its path inside the call's window. Each window is the service's complete log. */
const reachedOne = t => all(
  probeReached(t.probe?.status === 200 && t.probe.body?.ok === true, windowOf(t, 'probe_hits'), hits => ownGets(t, hits, `/qa/${t.marker}/probe`)),
  t.call?.status === 200 && t.call.body?.status === 200 && t.call.body?.body?.service === t.listen,
  windowOf(t, 'call_hits') && ownGets(t, t.call_hits, `/qa/${t.marker}/call`),
  t.elsewhere === 0);
const blockedOne = t => !windowOf(t, 'probe_hits') || !windowOf(t, 'call_hits') ? null
  : t.probe?.body?.ok !== true && t.call?.status !== 200 && t.probe_hits.length === 0 && t.call_hits.length === 0;

/** Pure verdict. `reached`: for every address form the probe answers `ok: true`, the call returns the
 * service's own answer, and the service on exactly that address logged the marked probe and call
 * (no other service saw that marker), each inside the window of its own operation. A receipt without
 * these windows is inconclusive. `blocked`: no address form reached its service. */
export function decide(o, expectation = EXPECTATION) {
  const forms = TARGETS.map(t => t.address);
  const complete = o.targets?.length === forms.length && forms.every(f => o.targets.some(t => t.address === f));
  if (!complete) return 'failed';
  // Source proof for the run receipt.
  return verdictOf(...o.targets.map(expectation === 'reached' ? reachedOne : blockedOne));
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; loopback fixture services on the same host';
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Connect an HTTP service that runs on the same computer, under every local address form, without a tunnel and without sign-in.',
    action: 'For localhost, 127.0.0.2 and [::1]: POST /v1/connectors (driver http, auth_type none, base_url on that address), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/call (GET a marked path). The services log the requests they receive.',
    expected: '"Every connector type can use one: HTTP, GraphQL, S3, SFTP, PostgreSQL and MCP." Local hosts: "localhost", "every other address that starts with 127.", "[::1]". "Both http:// and https:// work, with any port". "Local services start without sign-in." Default "connectors.local_servers | allow".',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-1; design.md row J1' };
  const services = [];
  await runJourney(row, async () => {
    for (const t of TARGETS) services.push({ ...t, service: await startLoopbackService(t.listen) });
    const { key } = await journey.owner();
    const steps = connectorSteps(journey);
    const at = now();
    const targets = [];
    for (const s of services) {
      const marker = randomUUID().slice(0, 12);
      const baseUrl = `http://${s.address}:${s.service.port}`;
      const connector = await steps.createHttp(key, { slug: 'qa-local-' + marker, baseUrl, marker });
      const probe = await within(s.service.requests, () => steps.probe(key, connector.id));
      const call = await within(s.service.requests, () => steps.call(key, connector.id, marker));
      targets.push({ address: s.address, listen: s.listen, base_url: baseUrl, marker, connector_id: connector.id,
        connector_auth_type: connector.auth_type, probe: probe.result, probe_hits: probe.hits,
        call: { status: call.result.status, body: call.result.body }, call_hits: call.hits });
    }
    for (const t of targets) {
      t.hits = hitsFor(services.find(s => s.address === t.address).service.requests, t.marker);
      t.elsewhere = services.filter(s => s.address !== t.address).reduce((n, s) => n + hitsFor(s.service.requests, t.marker).length, 0);
    }
    const observed = { at, targets };
    row.observed = observed;
    row.outcome_readback = targets.map(t => `${t.address}: probe HTTP ${t.probe.status} ok=${t.probe.body?.ok}` +
      (t.probe.body?.detail ? ` (${t.probe.body.detail})` : '') + `; call HTTP ${t.call.status} upstream ${t.call.body?.status ?? t.call.body?.code}` +
      `; service log ${t.hits.map(h => h.method + ' ' + h.path.split('/').pop()).join(', ') || 'empty'}; other services ${t.elsewhere}`).join('. ') + '.';
    row.status = decide(observed, flipped() ? 'blocked' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.service.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
