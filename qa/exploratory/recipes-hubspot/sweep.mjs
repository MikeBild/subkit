import assert from 'node:assert/strict';

export function checkSweep(sweep, fixtureDeals) {
  if (sweep.sweepMode === 'legacy') {
    assert.equal(sweep.attempts[0].output?.deals_in_window, 1);
    assert.ok(sweep.attempts[1].output?.prior_sweep);
    return;
  }
  assert.equal(sweep.sweepMode, 'search');
  const due = fixtureDeals.find(row => row.id === '701');
  assert.equal(due?.properties.dealstage, 'closedlost');
  assert.equal(sweep.provider_calls.length, 2);
  assert.equal(sweep.attempts.length, 2);
  assert.ok(sweep.attempts.every(attempt => attempt.id && attempt.status === 'succeeded'));
  assert.notEqual(sweep.attempts[0].id, sweep.attempts[1].id);
  for (const [index, call] of sweep.provider_calls.entries()) {
    assert.equal(sweep.attempts[index].callsThroughAttempt, index + 1);
    assert.equal(call.method, 'POST');
    assert.equal(call.path, '/crm/v3/objects/deals/search');
    assert.equal(call.status, 200);
    const filters = call.body.filterGroups[0].filters;
    assert.ok(filters.some(f => f.propertyName === 'dealstage' && f.operator === 'EQ' && f.value === 'closedlost'));
    const range = filters.find(f => f.propertyName === 'closedate' && f.operator === 'BETWEEN');
    const start = Number(range.value);
    const end = Number(range.highValue);
    assert.equal(end - start, 7 * 86400000);
    assert.ok(start <= Date.parse(due.properties.closedate) && Date.parse(due.properties.closedate) <= end);
    assert.equal(call.response.total, 1);
    assert.deepEqual(call.response.results.map(row => row.id), [due.id]);
    for (const key of ['dealname', 'closedate', 'dealstage'])
      assert.equal(call.response.results[0].properties[key], due.properties[key]);
    const digest = sweep.attempts[index].output;
    assert.equal(digest.swept_at, new Date(start).toISOString());
    assert.equal(digest.deals_in_window, 1);
    assert.equal(digest.prior_sweep_size, index === 0 ? null : 1);
    assert.equal(digest.new_since_last_sweep, 1 - index);
    assert.deepEqual(digest.deals, [{id:due.id, dealname:due.properties.dealname,
      closedate:due.properties.closedate, seen_before:index === 1}]);
  }
}
