import assert from 'node:assert/strict';

export function localGateway(port) {
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) throw new Error('Invalid fixture port');
  return {
    name: 'Synthetic local gateway', kind: 'openai_compatible', preset_id: 'litellm',
    base_url: 'http://127.0.0.1:' + port + '/v1', api_key: 'synthetic-offline',
    verify_model: 'gpt-4.1-mini',
  };
}

export const modelStep = {
  id: 'ask',
  kind: 'model',
  depends_on: ['prepare'],
  prompt: 'Return a synthetic summary for monthly-spend-marker',
  output_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary'],
    properties: {summary: {type: 'string'}},
  },
};

export function splitLedger(entries, tenant, gatewayId, model) {
  const rows = [];
  let catalogErrors = 0;
  for (const row of entries) {
    if (row.flow === 'catalog_describe' && row.result === 'error' &&
        row.tenant_id === tenant && row.connection_id === gatewayId && row.model === model &&
        row.execution_id === null && row.unpriced === true && row.audio_seconds === 0 &&
        row.prompt_tokens === 0 && row.completion_tokens === 0 && row.total_tokens === 0 &&
        row.cache_read_tokens === 0 && row.cache_creation_tokens === 0) catalogErrors++;
    else rows.push(row);
  }
  return {rows, catalogErrors};
}

export function checkedUsage(rows, phase, gatewayId, model) {
  const [probe, ...work] = rows.filter(row => row.result === 'success');
  const expected = ['success'];
  if (phase !== 'setup') expected.push('success');
  if (['parked', 'control', 'resumed'].includes(phase)) expected.push('quota_exhausted');
  if (phase === 'resumed') expected.push('success');
  assert.deepEqual(rows.map(row => row.result), expected, phase + ' ledger sequence');
  if (expected.includes('quota_exhausted')) {
    const refusal = rows[2];
    assert.equal(refusal.flow, 'workflow_step');
    assert.equal(refusal.model, model);
    assert.equal(refusal.spend_refusal, true);
    assert.equal(refusal.connection_id, null);
    assert.equal(refusal.execution_id, null);
    assert.equal(refusal.unpriced, true);
    assert.equal(refusal.latency_ms, 0);
    assert.equal(refusal.prompt_tokens, 0);
    assert.equal(refusal.completion_tokens, 0);
    assert.equal(refusal.total_tokens, 0);
  }
  assert.equal(probe?.flow, 'capability_test');
  for (const row of [probe, ...work]) {
    assert.equal(row.connection_id, gatewayId);
    assert.equal(row.model, model);
    assert.equal(row.result, 'success');
    assert.equal(row.currency, 'USD');
    assert.equal(row.source, 'catalog_estimate');
    assert.equal(row.amount, row === probe ? 0 : 21);
    assert.equal(row.completion_tokens, row === probe ? 0 : 1000000);
  }
  assert.ok(work.every(row => row.flow === 'workflow_step'));
  return work;
}
