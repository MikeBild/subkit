// Mutation check (spec quality rule): the recorded observations of a real run on the pinned
// release pass under the journey's expectation and fail under the flipped one. Live variant:
// QA_FLIP_EXPECTATION=1 bash local.sh <results> must report `failed`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, MATRIX, addressOf, decide } from './decide.mjs';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.3.0.json', import.meta.url))).observed;
const copy = () => JSON.parse(JSON.stringify(recorded));

test('the recorded run passes with the expectation and fails with it flipped', () => {
  assert.equal(decide(copy(), EXPECTATION).status, 'passed');
  const flipped = decide(copy(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^C-5 localhost none/);
});

test('the matrix covers localhost, 127.x and [::1] with none and Bearer', () => {
  assert.deepEqual([...new Set(MATRIX.map(c => c.host))], ['localhost', '127.0.0.2', '[::1]']);
  assert.deepEqual([...new Set(MATRIX.map(c => c.signIn))], ['none', 'key']);
  assert.equal(addressOf({ host: '[::1]', signIn: 'key' }, 9), 'http://[::1]:9/bearer');
});

const deviations = [
  ['preselected key instead of none', o => { o.cells[2].preselected = 'key'; }, /^C-1 127\.0\.0\.2 none/],
  ['save refused', o => { o.cells[1].saved = 400; }, /^C-2 localhost key/],
  ['test fails', o => { o.cells[3].test = { status: 200, ok: false }; }, /^C-3 127\.0\.0\.2 key/],
  ['stored without key', o => { o.cells[5].readback.auth_type = 'none'; }, /^C-4 \[::1\] key/],
  ['stored address changed', o => { o.cells[4].readback.base_url += '/x'; }, /^C-4 \[::1\] none/],
  ['service saw nothing', o => { o.cells[0].received = { received: false, presented: null, status: null }; }, /^C-5 localhost none/],
  ['key not sent', o => { o.cells[1].received.presented = 'none'; }, /^C-5 localhost key/],
  ['service refused', o => { o.cells[5].received.status = 401; }, /^C-5 \[::1\] key/],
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
