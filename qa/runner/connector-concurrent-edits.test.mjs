import { expect, test } from 'bun:test';
import { observe, evaluate } from '../mcp/concurrent-edits/case.mjs';
const expected = { display_name: 'Revised synthetic connector', description: 'Revised synthetic description',
  slug: 'qa-parallel', driver: 'http', auth_type: 'none', environment: 'dev', base_url: 'https://supplier.example.test' };
const good = () => ({ edits: [{ status: 200 }, { status: 200 }], http: { status: 200, result: { ...expected } }, mcp: { protocol_error: false, ok: true, data: { connector: { ...expected }, placeholders: {} } } });
test('AC-1: both successful edits and fresh readbacks pass', () => expect(evaluate(good(), expected)).toBe('passed'));
for (const [label, change] of [
  ['version conflict', o => o.edits[1] = { status: 409, result: { code: 'conflict' } }],
  ['HTTP lost name', o => o.http.result.display_name = 'Original'],
  ['MCP lost description', o => o.mcp.data.connector.description = 'Original'],
  ['HTTP read error', o => o.http.status = 500],
  ['MCP protocol error', o => o.mcp.protocol_error = true],
  ['missing MCP connector', o => delete o.mcp.data.connector],
]) test('AC-1: fails and retains evidence for ' + label, () => {
  const observed = good(); change(observed);
  const before = JSON.stringify(observed);
  expect(evaluate(observed, expected)).toBe('failed');
  expect(JSON.stringify(observed)).toBe(before);
});
test('AC-1: overlapping partial edits settle before independent reads', async () => {
  const calls = [];
  let release;
  const gate = new Promise(resolve => release = resolve);
  const run = observe({
    edit: async (identity, body) => { calls.push([identity, body]); await gate; return { status: 200 }; },
    http: async () => { calls.push('HTTP'); return good().http; },
    mcp: async () => { calls.push('MCP'); return good().mcp; },
  }, expected);
  await Promise.resolve();
  expect(calls).toEqual([[0, { name: expected.display_name }], [1, { description: expected.description }]]);
  release();
  expect(evaluate(await run, expected)).toBe('passed');
  expect(calls.slice(2)).toEqual(['HTTP', 'MCP']);
});

import actualReadback from '../mcp/concurrent-edits/readback.fixture.json' with { type: 'json' };
test('AC-1: actual main Streamable HTTP readback passes', () => {
  expect(evaluate(actualReadback, expected)).toBe('passed');
});

for (const channel of ['http', 'mcp', 'mcp-unwrapped']) {
  for (const field of ['slug', 'driver', 'auth_type', 'environment', 'base_url']) {
    test(`AC-1: fails when ${channel} reports an overwritten unsent ${field}`, () => {
      const observed = good();
      if (channel === 'mcp-unwrapped') {
        observed.mcp.connector = observed.mcp.data.connector;
        delete observed.mcp.data;
      }
      const connector = channel === 'http' ? observed.http.result :
        channel === 'mcp' ? observed.mcp.data.connector : observed.mcp.connector;
      connector[field] = field === 'base_url' ? 'https://supplier.example.test/qa-overwritten' : 'overwritten';
      const evidence = JSON.stringify(observed);
      expect(evaluate(observed, expected)).toBe('failed');
      expect(JSON.stringify(observed)).toBe(evidence);
    });
  }
}
