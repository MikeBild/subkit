// QA-9 journey J3 (success, AC-1 GraphQL and MCP): a self-hosted operator connects a GraphQL API on
// [::1] and an MCP server on localhost, both on the same computer and without sign-in. The GraphQL
// query and the MCP handshake reach the services, whose own logs show them; the MCP tools are listed.
// Row J3 in features/QA-9-1330-local-connectors-api/design.md; expected values fixed before the run.
import { consentVerified, provenance, withFixtureConsent } from '../../lib/functional-connector-consent.mjs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { all, connectorSteps, graphqlHandler, MCP_TOOL, mcpDiscoveryRequests, mcpHandler, now, operatorEvidence, probeReached, receiverTrace, sourceUrl, startLoopbackService, verdictOf, windowOf, within } from '../../lib/local-connectors.mjs';
import { createJourney, flipped, runJourney } from '../../lib/product-journey.mjs';

export const ID = 'operator-reaches-local-graphql-and-mcp-servers';
export const evidence = results => operatorEvidence(ID, sourceUrl(51), results);
export const EXPECTATION = 'reached';

const exactAt = (hits, path, method) => hits.every(h => h.method === method && h.path === path && !h.query);
const mcpPath = m => `/qa/${m.marker}/mcp`;
const graphqlPath = g => `/qa/${g.marker}/graphql`;
/** GraphQL: the probe's own window holds only POSTs to the configured endpoint; the call's window holds
 * exactly the marked query. Each window is the receiver's complete log while that operation ran. */
const graphqlReached = g => all(
  probeReached(g.probe?.status === 200 && g.probe.body?.ok === true, windowOf(g, 'probe_hits'),
    hits => exactAt(hits, graphqlPath(g), 'POST') && !hits.some(h => String(h.body?.query ?? '').includes(g.marker))),
  g.call?.status === 200 && g.call.body?.body?.data?.qa?.service === '::1',
  windowOf(g, 'call_hits') && (g.call_hits.length === 1 && exactAt(g.call_hits, graphqlPath(g), 'POST') &&
    String(g.call_hits[0].body?.query ?? '').includes(g.marker)));
// Owner decision #1447, following #1254's authenticatedDiscovery: optional discovery fallback
// at this fixture's configured path only. Keep the shared verifier unchanged for other journeys.
function fixtureDiscovery(hits, path) {
  const rows = receiverTrace(hits);
  if (rows[0]?.rpc !== 'server/discover') return mcpDiscoveryRequests(rows, path);
  const first = rows[0];
  const rest = rows.slice(1);
  return first.method === 'POST' && first.path === path && !first.query &&
    rest[0]?.rpc === 'initialize' && rest[1]?.rpc === 'notifications/initialized' &&
    mcpDiscoveryRequests(rest, path);
}
/** MCP: the probe's own window holds one handshake with tools/list; inspect's window holds another. */
const mcpReached = m => all(
  probeReached(m.probe?.status === 200 && m.probe.body?.ok === true, windowOf(m, 'probe_hits'),
    hits => fixtureDiscovery(hits, mcpPath(m))),
  m.inspect?.status === 200 && Array.isArray(m.inspect.body?.tools) && m.inspect.body.tools.length === 1 && m.inspect.body.tools[0]?.name === MCP_TOOL.name,
  windowOf(m, 'inspect_hits') && fixtureDiscovery(m.inspect_hits, mcpPath(m)));
const windowed = (x, names) => names.every(n => windowOf(x, n));
const nothingReached = (x, names) => x.probe?.body?.ok !== true && names.every(n => x[n].length === 0);
const GRAPHQL_WINDOWS = ['probe_hits', 'call_hits'], MCP_WINDOWS = ['probe_hits', 'inspect_hits'];

/** Pure verdict. `reached`: the GraphQL probe is ok and the service logged the probe's request inside
 * the probe's window; the query returns the service's own answer and the call's window holds the marked
 * query. The MCP probe is ok and its window holds a handshake with tools/list; inspect lists the fixture's
 * tool and its own window holds a second handshake. Requests of a later operation never count for the
 * probe. A receipt without these windows is inconclusive. `blocked`: neither service saw a request. */
export function decide(o, expectation = EXPECTATION) {
  if (!o.graphql || !o.mcp) return 'failed';
  // Source proof for the run receipt.
  if (expectation === 'reached') return verdictOf(consentVerified(o.consent), graphqlReached(o.graphql), mcpReached(o.mcp));
  if (!windowed(o.graphql, GRAPHQL_WINDOWS) || !windowed(o.mcp, MCP_WINDOWS)) return 'inconclusive';
  return nothingReached(o.graphql, GRAPHQL_WINDOWS) && nothingReached(o.mcp, MCP_WINDOWS) ? 'passed' : 'failed';
}

async function main() {
  const journey = createJourney(ID);
  journey.report.provenance = provenance();
  journey.report.surface = 'Engine HTTP API with the operator\'s API key; loopback GraphQL and MCP fixture services on the same host';
  const row = { id: ID, status: 'inconclusive',
    ...evidence(),
    goal: 'Connect a GraphQL API and an MCP server that run on the same computer, without sign-in, and use them.',
    action: 'Assert initial Egress consent request and zero delivery; explicitly authorize fixture-scoped operations through the synthetic operator session, then clean up only test-owned state. POST /v1/connectors driver graphql (auth_type none, base_url http://[::1]:<port>/qa/<marker>/graphql), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/call with a query; POST /v1/connectors driver mcp (auth_type none, base_url http://localhost:<port>/qa/<marker>/mcp), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/mcp/inspect. The services log what they receive.',
    expected: '"Every connector type can use one: HTTP, GraphQL, S3, SFTP, PostgreSQL and MCP." Example local MCP server: "Choose MCP and enter http://localhost:8931/mcp as the address. Leave the sign-in at “None”. That is the default for local addresses. Save. SubKit checks the connection and lists the server’s tools."',
    contract: 'features/QA-9-1330-local-connectors-api/spec.md AC-1; design.md row J3' };
  const services = [];
  await runJourney(row, async () => {
    const gql = await startLoopbackService('::1', graphqlHandler('::1'));
    services.push(gql);
    const mcp = await startLoopbackService('127.0.0.1', mcpHandler());
    services.push(mcp);
    const { key } = await journey.owner();
    const steps = connectorSteps(journey);
    const at = now();
    const gm = randomUUID().slice(0, 12);
    const gpath = `/qa/${gm}/graphql`;
    const g = await journey.ok('/v1/connectors', { key, method: 'POST', body: { name: 'QA local GraphQL', slug: 'qa-local-gql-' + gm,
      driver: 'graphql', auth_type: 'none', environment: 'dev', base_url: `http://[::1]:${gql.port}${gpath}` } }, [201]);
    let m;
    try {
      const gprobe = await within(gql.requests, () => steps.probe(key, g.id));
      const query = () => journey.api(`/v1/connectors/${g.id}/call`, { key, method: 'POST',
        body: { method: 'POST', path: gpath, body: { query: `query QaLocal { qa { service } } # ${gm}` } } });
      const initial = await within(gql.requests, query);
      const deniedConsent = { result: { status: initial.result.status, body: initial.result.result }, hits: initial.hits };
      await withFixtureConsent(journey, deniedConsent, [{
        class: 'egress', area: 'graphql', connector_id: g.id, operation: 'query', mode: 'allow',
      }], async consent => {
        const gcall = await within(gql.requests, query);
        const mm = randomUUID().slice(0, 12);
        m = await journey.ok('/v1/connectors', { key, method: 'POST', body: { name: 'QA local MCP', slug: 'qa-local-mcp-' + mm,
          driver: 'mcp', auth_type: 'none', environment: 'dev', base_url: `http://localhost:${mcp.port}/qa/${mm}/mcp` } }, [201]);
        const mprobe = await within(mcp.requests, () => steps.probe(key, m.id));
        const minspect = await within(mcp.requests, () => journey.api(`/v1/connectors/${m.id}/mcp/inspect`, { key, method: 'POST' }));
        const inspect = minspect.result;
        // Each window is the receiver's complete log while that one operation ran (no marker filter).
        const observed = { at, consent,
          graphql: { marker: gm, connector_id: g.id, auth_type: g.auth_type, probe: gprobe.result, probe_hits: gprobe.hits,
            call: { status: gcall.result.status, body: gcall.result.result }, call_hits: gcall.hits },
          mcp: { marker: mm, connector_id: m.id, auth_type: m.auth_type, probe: mprobe.result, probe_hits: mprobe.hits,
            inspect: { status: inspect.status, body: inspect.result ? { tools: inspect.result.tools, server_version: inspect.result.server_version, code: inspect.result.code, message: inspect.result.message } : null },
            inspect_hits: minspect.hits },
          receiver_totals: { graphql: gql.requests.length, mcp: mcp.requests.length } };
        row.observed = observed;
        const gq = observed.graphql, mc = observed.mcp;
        row.outcome_readback = `GraphQL [::1]: probe HTTP ${gq.probe.status} ok=${gq.probe.body?.ok}${gq.probe.body?.detail ? ` (${gq.probe.body.detail})` : ''}; ` +
          `query HTTP ${gq.call.status} data.qa.service=${gq.call.body?.body?.data?.qa?.service ?? gq.call.body?.code}; service log during probe ${gq.probe_hits.length}, during query ${gq.call_hits.length}. ` +
          `MCP localhost: probe HTTP ${mc.probe.status} ok=${mc.probe.body?.ok}${mc.probe.body?.detail ? ` (${mc.probe.body.detail})` : ''}; inspect HTTP ${mc.inspect.status} tools ${(mc.inspect.body?.tools ?? []).map(t => t.name).join(', ') || mc.inspect.body?.code}; ` +
          `service log during probe ${mc.probe_hits.map(h => h.body?.method ?? h.method).join(', ') || 'empty'}; during inspect ${mc.inspect_hits.map(h => h.body?.method ?? h.method).join(', ') || 'empty'}.`;
      });
      row.status = decide(row.observed, flipped() ? 'blocked' : EXPECTATION);
    } finally {
      for (const id of [g.id, m?.id].filter(Boolean))
        await journey.ok(`/v1/connectors/${id}`, { key, method: 'DELETE' }, [200, 204]);
    }
  });
  await Promise.all(services.map(s => s.close()));
  journey.finish(row);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
