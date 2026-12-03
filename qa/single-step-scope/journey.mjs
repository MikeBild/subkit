import assert from 'node:assert/strict';

export async function checkSingleStepScope({api, report}) {
  const marker = 'QA_STOCK_é_47';
  const input = {batch: 'QA-frozen-inventory'};
  const previous = {id: 'previous', kind: 'transform', language: 'javascript',
    expression: 'return { marker: "QA_STOCK_é_47" };'};
  const selected = {id: 'selected', kind: 'transform', language: 'javascript',
    expression: 'return { observed: input.scope.previous?.data?.marker ?? "MISSING_SCOPE" };'};
  const submit = async body => {
    const result = await api('/v1/executions', {method: 'POST', body});
    assert.ok(result.execution_id);
    const path = '/v1/executions/' + result.execution_id;
    const detail = await api(path);
    const rows = (await api(path + '/steps')).items;
    return {request: body, id: result.execution_id, status: result.status, holdWrites: detail.hold_writes,
      source: detail.source_kind, output: rows.find(row => row.step_key === 'selected')?.output_preview,
      steps: rows.map(row => row.step_key), errors: result.error};
  };
  report.draft = await submit({source: 'draft', definition: {name: 'Synthetic inventory projection',
    steps: [previous, selected]}, hold_writes: true, input});
  report.noScope = await submit({source: 'step', step: selected, hold_writes: true, input});
  report.supplied = await submit({source: 'step', step: selected, hold_writes: true, input,
    scope: {previous: {data: {marker}}}});
  const value = row => row.output?.data?.observed ?? row.output?.observed;
  assert.equal(value(report.draft), marker);
  assert.equal(value(report.noScope), 'MISSING_SCOPE');
  assert.deepEqual(report.supplied.steps, ['selected']);
  assert.equal(report.supplied.source, 'step');
  const observed = value(report.supplied);
  if (observed === marker) report.status = 'passed';
  else if (observed === 'MISSING_SCOPE') report.status = 'failed';
}
