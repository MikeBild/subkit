import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observeRequest, scanEvidence} from './scan.mjs';

const event = (action, time, values) => JSON.stringify({tenant_id: 'workspace', module: 'scheduler',
  action: 'endpoint_contract_scan.' + action, ts: new Date(time).toISOString(), ...values});
const log = (start = {}, end = {}) => [event('started', 100, {operation_count: 3, ...start}),
  event('completed', 200, {probed: 3, flagged: 0, ...end})].join('\n');
const triple = ['control','finished','prepare'].map((name,i) => ({name, at: 110 + i, absent: true}));
test('workflow repeats remain visible even during a matched scan', () => {
  const counts = {prepare: 0, control: 0, finished: 0};
  const others = [];
  for (const {name, at} of triple) {
    observeRequest(counts, others, name, undefined, at);
    observeRequest(counts, others, name, name, at);
  }
  observeRequest(counts, others, 'prepare', 'prepare', 120);
  assert.deepEqual(counts, {prepare: 2, control: 1, finished: 1});
  assert.equal(scanEvidence(others, log(), 'workspace').matched, true);
  assert.equal(scanEvidence([], '', 'workspace').matched, true);
});
test('unmatched requests and invalid scan intervals remain deviations', () => {
  for (const invalid of ['', log({operation_count: 2}), log({}, {probed: 2}), log({}, {flagged: 1}),
    log({tenant_id: 'other'}), log({}, {tenant_id: 'other'}), log({ts: new Date(111).toISOString()}),
    log({}, {ts: new Date(111).toISOString()})])
    assert.equal(scanEvidence(triple, invalid, 'workspace').matched, false);
  for (const rows of [triple.slice(1), [...triple,triple[0]], [triple[1],...triple.slice(1)],
    [{...triple[0], absent: false}, ...triple.slice(1)]])
    assert.equal(scanEvidence(rows, log(), 'workspace').matched, false);
});
