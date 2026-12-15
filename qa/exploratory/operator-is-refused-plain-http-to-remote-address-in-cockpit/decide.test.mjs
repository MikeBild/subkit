// Mutation check (spec quality rule): the recorded observations of a real run on the pinned
// 13.3.0 release pass under its frozen historical expectation and fail under the flipped one.
// Current form observations are covered by qa/runner/connector-address-form.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, MESSAGE, decide, shows } from './fixtures/decide-v13.3.0.mjs';

const recorded = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.3.0.json', import.meta.url))).observed;
const copy = () => JSON.parse(JSON.stringify(recorded));

test('the recorded run passes with the expectation and fails with it flipped', () => {
  assert.equal(decide(copy(), EXPECTATION).status, 'passed');
  const flipped = decide(copy(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^R-1 remote-web/);
});

test('shows() wants the documented message as one whole line', () => {
  assert.equal(shows(MESSAGE), true);
  assert.equal(shows(MESSAGE + '\n\nNothing was changed.'), true);
  assert.equal(shows('Enter an address with https://.'), false);
  assert.equal(shows(MESSAGE + ' Extra'), false);
  assert.equal(shows(null), false);
});

const deviations = [
  ['remote web accepted', o => { Object.assign(o.cases[0], { message: null, step: 'signin' }); }, /^R-1 remote-web/],
  ['remote mcp other message', o => { o.cases[1].message = 'Invalid address'; }, /^R-1 remote-mcp/],
  ['local control refused', o => { Object.assign(o.cases[2], { message: MESSAGE, step: 'service' }); }, /^R-1 local-control/],
  ['a refused address was stored anyway', o => { o.connectors_after = 2; }, /^R-2/],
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

test('a missing case is inconclusive', () => {
  const observed = copy();
  observed.cases.pop();
  assert.equal(decide(observed).status, 'inconclusive');
});
