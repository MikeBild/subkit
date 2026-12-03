// Mutation check (spec quality rule): the recorded observations of a real run on the pinned
// release pass under the journey's expectation and fail under the flipped one. Live variant:
// QA_FLIP_EXPECTATION=1 bash local.sh <results> must report `failed`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, HEADER_NAME, MATRIX, addressOf, decide, receivedOf } from './decide.mjs';
import { MCP_TOOLS } from '../../lib/local-fixture.mjs';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.3.0.json', import.meta.url))).observed;
const copy = () => JSON.parse(JSON.stringify(recorded));

test('the recorded run passes with the expectation and fails with it flipped', () => {
  assert.equal(decide(copy(), EXPECTATION).status, 'passed');
  const flipped = decide(copy(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^C-6 localhost header/);
});

test('the matrix covers localhost, 127.x and [::1] with the key in X-API-Key', () => {
  assert.deepEqual(MATRIX.map(c => c.host), ['localhost', '127.0.0.2', '[::1]']);
  assert.deepEqual([...new Set(MATRIX.map(c => c.signIn))], ['header']);
  assert.equal(HEADER_NAME, 'X-API-Key');
  assert.equal(addressOf({ host: '[::1]', signIn: 'header' }, 9), 'http://[::1]:9/mcp/header');
  assert.deepEqual(EXPECTATION.tools, MCP_TOOLS.map(t => t.name));
});

test('receivedOf summarizes the MCP server log without values', () => {
  const line = (rpc, presented, status) => ({ kind: 'mcp', rpc, presented, status });
  assert.deepEqual(receivedOf([]), { received: false, presented: [], refused: 0, rpc: [] });
  assert.deepEqual(receivedOf([line('initialize', 'header', 200), line('notifications/initialized', 'header', 202),
    line(null, 'header', 405), line('tools/list', 'header', 200)]),
  { received: true, presented: ['header'], refused: 0, rpc: ['initialize', 'tools/list'] });
  assert.deepEqual(receivedOf([line('initialize', 'bearer', 401), line('initialize', 'header', 200)]),
    { received: true, presented: ['bearer', 'header'], refused: 1, rpc: ['initialize'] });
});

const deviations = [
  ['preselected key instead of none', o => { o.cells[1].preselected = 'key'; }, /^C-1 127\.0\.0\.2 header/],
  ['save refused', o => { o.cells[0].saved = 400; }, /^C-2 localhost header/],
  ['test fails', o => { o.cells[2].test = { status: 200, ok: false }; }, /^C-3 \[::1\] header/],
  ['stored as Bearer', o => { o.cells[2].readback.auth_type = 'bearer'; }, /^C-4 \[::1\] header/],
  ['stored as a remote driver', o => { o.cells[0].readback.driver = 'http'; }, /^C-4 localhost header/],
  ['stored address changed', o => { o.cells[1].readback.base_url += '/x'; }, /^C-4 127\.0\.0\.2 header/],
  ['no tools listed', o => { o.cells[1].tools = { status: 200, tools: [] }; }, /^C-5 127\.0\.0\.2 header/],
  ['inspect refused', o => { o.cells[0].tools.status = 502; }, /^C-5 localhost header/],
  ['server saw nothing', o => { o.cells[0].received = { received: false, presented: [], refused: 0, rpc: [] }; }, /^C-6 localhost header/],
  ['key also sent as Bearer', o => { o.cells[1].received.presented = ['bearer', 'header']; }, /^C-6 127\.0\.0\.2 header/],
  ['a call was refused', o => { o.cells[2].received.refused = 1; }, /^C-6 \[::1\] header/],
  ['tools/list never answered', o => { o.cells[2].received.rpc = ['initialize']; }, /^C-6 \[::1\] header/],
];
for (const [name, mutate, row] of deviations) {
  test(`a single deviation fails the journey: ${name}`, () => {
    const observed = copy();
    mutate(observed);
    const verdict = decide(observed);
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.deviation.row, row);
  });
}

test('an incomplete or reordered matrix is inconclusive, never passed', () => {
  const short = copy();
  short.cells.pop();
  assert.equal(decide(short).status, 'inconclusive');
  const swapped = copy();
  [swapped.cells[0], swapped.cells[1]] = [swapped.cells[1], swapped.cells[0]];
  assert.equal(decide(swapped).status, 'inconclusive');
});
