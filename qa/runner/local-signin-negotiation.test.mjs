import { expect, test } from 'bun:test';
import observed from '../lib/fixtures/local-connectors/signin-sdk-negotiation.json';
import { decide } from '../exploratory/operator-signs-in-to-local-test-server/journey.mjs';

// Captured on 282f43e09: both windows are discover, initialize, initialized, GET, tools/list.
const receipt = () => {
  const o = structuredClone(observed);
  o.oauth.connector = { id: o.oauth.connector_id, environment: 'dev', base_url: 'http://localhost:41001/mcp' };
  o.oauth.receiver_origin = 'http://localhost:41001';
  for (const row of o.oauth.mcp_requests) row.origin = o.oauth.receiver_origin;
  return o;
};

test('bug #1027: authenticated SDK negotiation at the dev connector passes without filtering raw rows', () => {
  const o = receipt();
  const before = structuredClone(o);
  expect(decide(o)).toBe('passed');
  expect(o).toEqual(before);
});

const mutations = [
  ['wrong receiver host', o => { o.oauth.mcp_requests[1].origin = 'http://other:41001'; }],
  ['wrong receiver port', o => { o.oauth.mcp_requests[1].origin = 'http://localhost:41002'; }],
  ['wrong configured destination', o => { o.oauth.connector.base_url = 'http://localhost:41002/mcp'; }],
  ['wrong environment', o => { o.oauth.connector.environment = 'prod'; }],
  ['wrong connector', o => { o.oauth.connector.id = 'other'; }],
  ['missing destination evidence', o => { delete o.oauth.mcp_requests[1].origin; }],
  ['failed probe', o => { o.oauth.probe.body.ok = false; }],
  ['empty probe window', o => { o.oauth.inspect_start = o.oauth.probe_start; }],
];
for (const start of [1, 6]) {
  mutations.push(
    [`${start}: discovery at another destination`, o => { o.oauth.mcp_requests[start].origin = 'http://localhost:41002'; }],
    [`${start}: discovery missing`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) rows.splice(start, 1); if (start === 1) o.oauth.inspect_start--; }],
    [`${start}: extra discovery`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) rows.splice(start, 0, { ...rows[start] }); if (start === 1) o.oauth.inspect_start++; }],
    [`${start}: refused discovery token`, o => { o.oauth.mcp_decisions[start].accepted = false; }],
    [`${start}: missing discovery token verdict`, o => { delete o.oauth.mcp_decisions[start].accepted; }],
    [`${start}: wrong path`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) rows[start].path = '/other'; }],
    [`${start}: discovery after initialize`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) [rows[start], rows[start + 1]] = [rows[start + 1], rows[start]]; }],
    [`${start}: GET before initialization`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) [rows[start + 1], rows[start + 3]] = [rows[start + 3], rows[start + 1]]; }],
    [`${start}: duplicate discovery`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) rows[start + 1] = { ...rows[start] }; }],
    [`${start}: query on discovery`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) rows[start].query = true; }],
    [`${start}: unrelated method`, o => { for (const rows of [o.oauth.mcp_requests, o.oauth.mcp_decisions]) rows[start].rpc = 'ping'; }],
  );
}
for (const [name, mutate] of mutations) test(`negotiation rejects ${name}`, () => {
  const o = receipt();
  mutate(o);
  expect(decide(o)).toBe('failed');
});

test('discovery never bypasses the fixture token guard', async () => {
  const { guarded } = await import('../exploratory/operator-signs-in-to-local-test-server/journey.mjs');
  const { mcpHandler, startLoopbackService } = await import('../lib/local-connectors.mjs');
  const decisions = [];
  const service = await startLoopbackService('127.0.0.1', guarded(
    (headers) => headers.authorization === 'Bearer synthetic-issued', decisions, mcpHandler(),
  ));
  try {
    for (const token of [null, 'wrong-environment-token', 'synthetic-issued']) {
      const response = await fetch(service.origin + '/mcp', {
        method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'server/discover' }),
      });
      expect(response.status).toBe(token === 'synthetic-issued' ? 200 : 401);
      if (token === 'synthetic-issued') expect((await response.json()).error.code).toBe(-32601);
    }
    expect(decisions.map(d => d.accepted)).toEqual([false, false, true]);
    expect(service.requests.map((r) => r.body.method)).toEqual(['server/discover', 'server/discover', 'server/discover']);
  } finally { await service.close(); }
});
