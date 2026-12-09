// QA-9 journey J6 (success with a control, AC-8): an operator lets SubKit discover an API from its
// OpenAPI document. An API that only declares an optional API-key scheme yields a connector proposal
// without a required key; the same API with the scheme required (control) yields one that asks for
// the key. The QA service listens on FIXTURE_HOST and logs the discovery's reads of its document.
// Row J6 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { connectorSteps, exactGets, now, operatorEvidence, quotedSourceUrls, receiverTrace, startLoopbackService } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'discovery-keeps-optional-openapi-scheme-optional';
const releaseNote = 'Fewer needless keys: connector discovery no longer asks for a key when an API only declares one as optional.';
export async function evidence(results, options) {
  const [url] = await quotedSourceUrls('apps/cockpit/src/app/release-notes.generated.ts', [releaseNote], options);
  return operatorEvidence(ID, url, results);
}
export const EXPECTATION = 'optional_stays_optional';
export const FIXTURE_HOST = '203.0.113.1';

/** Omit required to declare the header scheme alone. False adds an anonymous alternative,
 * and true requires the key. The operation inherits the document's security requirements. */
export function openapiDocument(marker, required) {
  const doc = { openapi: '3.0.3', info: { title: `QA local inventory ${marker}`, version: '1.0.0' },
    servers: [{ url: '/qa/' + marker }],
    components: { securitySchemes: { QaKey: { type: 'apiKey', in: 'header', name: 'X-QA-Key' } } },
    paths: { '/items': { get: { operationId: 'listItems', summary: 'List the items', responses: { 200: { description: 'The items' } } } } } };
  if (required !== undefined) doc.security = required ? [{ QaKey: [] }] : [{}, { QaKey: [] }];
  return doc;
}

/** Read the requirement of this fixture's declared API key. Null means the evidence is missing. */
export function asksForKey(result) {
  if (!Array.isArray(result?.auth_schemes) || result.auth_schemes.length !== 1) return null;
  const [scheme] = result.auth_schemes;
  if (scheme?.name !== 'QaKey' || scheme.type !== 'apiKey' || scheme.location !== 'header') return null;
  return typeof scheme.required === 'boolean' ? scheme.required : null;
}

function discovered(leg) {
  const result = leg.result;
  const path = '/qa/' + leg.marker + '/openapi.json';
  if (!URL.canParse(leg.base_url)) return false;
  const base = new URL(leg.base_url);
  return base.origin + '/qa/' + leg.marker === leg.base_url && base.hostname === FIXTURE_HOST && base.protocol === 'http:' &&
    leg.status === 200 && leg.source === 'fresh' && result?.strategy === 'openapi-direct' &&
    result.spec_version === 'openapi-3' && result.source_url === leg.base_url + '/openapi.json' &&
    result.title === 'QA local inventory ' + leg.marker &&
    Array.isArray(result.endpoints) && result.endpoints.length === 1 && result.endpoints.every(e => e?.method === 'GET' && e.path === '/items' && e.operation_id === 'listItems') &&
    leg.hits === 1 && exactGets(leg.requests, [path]);
}

/** Discovery could not run at all (an environment gap, not a verdict on the product). */
export const unavailable = leg => leg.status === 503 && leg.code === 'discovery_unavailable' && !refusedTarget(leg);
/** The egress guard refused the fixture address itself. */
export const refusedTarget = leg => leg.status !== 200 &&
  /\b(private_ip_blocked|private_ip_resolved|dns_resolution_failed|local_target_[a-z_]+|local_name_resolved_elsewhere|tenant_context_unavailable): /.test(String(leg.message ?? ''));

/** Pure verdict. `optional_stays_optional`: with the default settings the discovery of the API at
 * FIXTURE_HOST, an address the strict egress guard permits, answers 200, reads the document from the
 * service and does not ask for a key; with `egress.mode: permissive` the optional API again asks for no
 * key while the control with the required scheme asks for one. An egress refusal of the fixture
 * address is a failure. `asks_anyway`: the optional API asks for a key. A 503 `discovery_unavailable`
 * for any other reason is inconclusive. */
export function decide(o, expectation = EXPECTATION) {
  const optionalLegs = [o.declared_only, o.default_optional, o.optional];
  const legs = [...optionalLegs, o.required];
  if (legs.some(l => !l)) return 'failed';
  if (legs.some(unavailable)) return 'inconclusive';
  // Source proof for the run receipt.
  if (!legs.every(discovered) || asksForKey(o.required.result) !== true) return 'failed';
  const optional = optionalLegs.map(l => asksForKey(l.result));
  const matches = expectation === 'optional_stays_optional' ? optional.every(r => r === false) : optional.includes(true);
  return matches ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; a QA service on ' + FIXTURE_HOST + ' publishing an OpenAPI document';
  const row = { id: ID, status: 'inconclusive',
    goal: 'Connect an API by discovery without being asked for a key the API does not need.',
    action: 'POST /v1/connectors/discover for an OpenAPI document served on ' + FIXTURE_HOST + ' that only declares a header key, then for one that offers anonymous access as an alternative. With egress.mode permissive, repeat the anonymous alternative and discover a document that requires the key. Each service logs its own document reads.',
    expected: `Release notes 13.3.0: "${releaseNote}"`,
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-8; design.md row J6' };
  const services = [];
  await runJourney(row, async () => {
    Object.assign(row, await evidence());
    const { key } = await journey.owner();
    const at = now();
    const leg = async required => {
      const marker = randomUUID().slice(0, 12);
      const doc = openapiDocument(marker, required);
      const docPath = `/qa/${marker}/openapi.json`;
      const service = await startLoopbackService(FIXTURE_HOST, request => {
        const path = new URL(request.url, 'http://x').pathname;
        return request.method === 'GET' && path === docPath ? { status: 200, json: doc } : { status: 404, json: { error: 'not found' } };
      });
      services.push(service);
      const base = `http://${FIXTURE_HOST}:${service.port}/qa/${marker}`;
      const found = await journey.api('/v1/connectors/discover', { key, method: 'POST', body: { base_url: base, ingestion_url: base + '/openapi.json', force_refresh: true } });
      return { marker, base_url: base, status: found.status, source: found.result?.source ?? null, code: found.result?.code ?? null, message: found.result?.message ?? null,
        result: found.result?.result ?? null, asks_for_key: found.status === 200 ? asksForKey(found.result?.result) : null,
        hits: service.requests.length, requests: receiverTrace(service.requests) };
    };
    const declared_only = await leg();
    const default_optional = await leg(false);
    const egress = await connectorSteps(journey).setSetting(key, 'egress.mode', 'permissive');
    const optional = await leg(false);
    const required = await leg(true);
    const observed = { at, declared_only, default_optional, egress: { status: egress.status, effective: egress.effective }, optional, required };
    row.observed = observed;
    const d = l => `HTTP ${l.status} ${l.code ?? ''} ${String(l.message ?? '').replace(/^.*?(openapi-direct:[^;]*).*$/s, '$1').slice(0, 160)} source ${l.source}; asks for a key: ${l.asks_for_key}; service read ${l.requests.map(r => r.method + ' ' + r.path).join(', ') || 'nothing'}`;
    row.outcome_readback = `Default settings, declared-only scheme: ${d(declared_only)}. Anonymous alternative: ${d(default_optional)}. ` +
      `egress.mode ${egress.effective}: anonymous alternative: ${d(optional)}; required scheme (control): ${d(required)}.`;
    row.status = decide(observed, flipped() ? 'asks_anyway' : EXPECTATION);
  });
  await Promise.all(services.map(s => s.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
