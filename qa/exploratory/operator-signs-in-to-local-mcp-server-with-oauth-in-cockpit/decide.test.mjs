// Mutation check (spec quality rule). The recorded run on the pinned release v13.3.0 fails at C-3:
// the Cockpit's "Connect account" cannot start the sign-in at the local authorization server
// (502 mcp_authorization_failed). Because the product deviates before the renewal row, the flipped
// expectation is also checked on observations of the documented behaviour (`documented()`, derived
// from the recorded run, not a real run): they pass under the expectation and fail under FLIPPED.
// Live variant: QA_FLIP_EXPECTATION=1 bash local.sh <results> must report `failed`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, MATRIX, TOOLS, addressOf, decide, receivedOf, renewedOf } from './decide.mjs';
import { MCP_TOOLS } from '../../lib/local-fixture.mjs';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.3.0.json', import.meta.url))).observed;
const copy = () => JSON.parse(JSON.stringify(recorded));

// What the docs promise (L51, L62): signed in once, tested, tools listed, renewed without a second sign-in.
function documented() {
  const observed = copy();
  for (const seen of observed.cells) {
    seen.signed_in = { start: 200, back_in_cockpit: true, authorize: 1, code_exchanged: 1 };
    seen.test = { status: 200, ok: true };
    seen.readback = { status: 200, driver: 'mcp', base_url: addressOf(seen.cell, observed.port), auth_type: 'oauth2' };
    seen.tools = { status: 200, tools: TOOLS };
    seen.received = { received: true, presented: ['bearer'], refused: 0, rpc: ['initialize', 'tools/list'], issued_token: true };
    seen.renewed = { status: 200, tools: TOOLS, refreshed: true, newer_token_accepted: true, browser_sign_ins: 1 };
  }
  return observed;
}

test('the recorded v13.3.0 run fails at the sign-in start of the first address', () => {
  const verdict = decide(copy(), EXPECTATION);
  assert.equal(verdict.status, 'failed');
  assert.match(verdict.deviation.row, /^C-3 localhost oauth/);
  assert.deepEqual(verdict.deviation.actual, { start: 502, back_in_cockpit: false, authorize: 0, code_exchanged: 0 });
  assert.deepEqual(recorded.cells.map(c => [c.saved, c.signed_in.start, c.sign_in_refusal.code]),
    [[201, 502, 'mcp_authorization_failed'], [201, 502, 'mcp_authorization_failed'], [201, 502, 'mcp_authorization_failed']]);
  assert.equal(decide(copy(), FLIPPED).status, 'failed');
});

test('documented behaviour passes with the expectation and fails with it flipped, at the renewal row', () => {
  assert.equal(decide(documented(), EXPECTATION).status, 'passed');
  const flipped = decide(documented(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^C-8 localhost oauth/);
});

test('the matrix covers localhost, 127.x and [::1] with OAuth', () => {
  assert.deepEqual(MATRIX.map(c => c.host), ['localhost', '127.0.0.2', '[::1]']);
  assert.equal(addressOf({ host: '[::1]', signIn: 'oauth' }, 9), 'http://[::1]:9/mcp/oauth');
  assert.deepEqual(TOOLS, MCP_TOOLS.map(t => t.name));
});

test('receivedOf needs every answered call to carry a token issued by the local authorization server', () => {
  const line = (rpc, status, serial) => ({ kind: 'mcp', rpc, presented: 'bearer', status, serial });
  assert.deepEqual(receivedOf([line('initialize', 200, 1), line('tools/list', 200, 1), line(null, 405, 1)]),
    { received: true, presented: ['bearer'], refused: 0, rpc: ['initialize', 'tools/list'], issued_token: true });
  assert.equal(receivedOf([line('initialize', 200, null)]).issued_token, false);
  assert.equal(receivedOf([]).issued_token, false);
});

test('renewal ties a successful grant to this login and its final tools readback', () => {
  const signIn = { kind: 'oauth', endpoint: 'authorize', status: 302 };
  const grant = { kind: 'oauth', endpoint: 'token', grant_type: 'refresh_token', status: 200, initial_serial: 1, serial: 2 };
  const listing = { kind: 'mcp', rpc: 'tools/list', status: 200, serial: 2, host: 'localhost:9000', ts: '2026-01-01T10:01:01Z' };
  const run = lines => renewedOf({ inspected: { status: 200, tools: TOOLS }, cellLines: [signIn, ...lines],
    inspectedAfter: '2026-01-01T10:01:00Z', mcpHost: listing.host, firstSerial: 1 });
  assert.deepEqual(run([grant, listing]), EXPECTATION.renewed);
  for (const lines of [
    [listing], [listing, grant], [{ ...grant, initial_serial: 3 }, listing],
    [{ ...grant, status: 400 }, listing], [grant, { ...listing, serial: 3 }],
    [grant, { ...listing, host: 'localhost:9001' }], [grant, { ...listing, rpc: 'initialize' }],
    [grant, { ...listing, ts: '2026-01-01T10:00:59Z' }], [grant, { ...listing, status: 401 }],
  ]) assert.equal(run(lines).newer_token_accepted, false);
  assert.equal(run([signIn, grant, listing]).browser_sign_ins, 2);
});

const deviations = [
  ['tested but failing', o => { o.cells[0].test = { status: 200, ok: false }; }, /^C-4 localhost oauth/],
  ['stored without OAuth', o => { o.cells[1].readback.auth_type = 'none'; }, /^C-5 127\.0\.0\.2 oauth/],
  ['no tools', o => { o.cells[2].tools.tools = []; }, /^C-6 \[::1\] oauth/],
  ['token not from the local server', o => { o.cells[0].received.issued_token = false; }, /^C-7 localhost oauth/],
  ['second browser sign-in needed', o => { o.cells[2].renewed.browser_sign_ins = 2; }, /^C-8 \[::1\] oauth/],
];
for (const [name, mutate, row] of deviations) {
  test(`a single deviation from documented behaviour fails the journey: ${name}`, () => {
    const observed = documented();
    mutate(observed);
    const verdict = decide(observed);
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.deviation.row, row);
  });
}

test('an incomplete or reordered matrix is inconclusive, never passed', () => {
  const short = documented();
  short.cells.pop();
  assert.equal(decide(short).status, 'inconclusive');
  const swapped = documented();
  [swapped.cells[0], swapped.cells[1]] = [swapped.cells[1], swapped.cells[0]];
  assert.equal(decide(swapped).status, 'inconclusive');
});

test('a refused account still yields the connection test and the independent stored configuration', async () => {
  const { observeSavedConnector } = await import('./saved-connector.mjs');
  const seen = { test: null, readback: null };
  const authorization = await observeSavedConnector(seen, {
    signIn: async () => null,
    testConnection: async () => ({ status: 200, ok: false }),
    readConnector: async () => ({ status: 200, result: {
      driver: 'mcp', base_url: 'http://[::1]:9001/mcp/oauth', auth_type: 'oauth2', config: { mcp: { transport: 'http' } },
    } }),
  });
  assert.deepEqual(seen.test, { status: 200, ok: false });
  assert.deepEqual(seen.readback, { status: 200, driver: 'mcp', base_url: 'http://[::1]:9001/mcp/oauth', auth_type: 'oauth2' });
  assert.deepEqual(seen.stored_config, { mcp: { transport: 'http' } });
  assert.equal(authorization, null);
});

test('the saved connector remains in the receipt when the browser cannot reach Test connection', async () => {
  const { observeSavedConnector } = await import('./saved-connector.mjs');
  const seen = { test: null, readback: null };
  await assert.rejects(observeSavedConnector(seen, {
    signIn: async () => ({ signedIn: true }),
    testConnection: async () => { throw new Error('test control unavailable'); },
    readConnector: async () => ({ status: 200, result: { driver: 'mcp', auth_type: 'oauth2' } }),
  }), /test control unavailable/);
  assert.equal(seen.readback.status, 200);
  assert.equal(seen.readback.auth_type, 'oauth2');
  assert.equal(seen.test, null);
});
