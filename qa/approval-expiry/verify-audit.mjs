import assert from 'node:assert/strict';

export function verifyAudit(observations) {
  const { gui, reads } = observations;
  const { recovered, renewed, held, audit } = reads;
  assert.deepEqual(gui.resume, { http: 200, paused: false });
  assert.equal(recovered.authority, renewed.id);
  assert.equal(recovered.occurrence.schedule_id, held.schedule_id);
  assert.equal(recovered.occurrence.run_outcome, 'succeeded');
  assert.equal(recovered.artifact, '# QA-STOCK — 17 units');
  assert.deepEqual(recovered.output, {
    units: 17, reference: 'QA-STOCK', summary: '# QA-STOCK — 17 units',
  });
  assert.ok(audit.grant.some(row => row.action === 'workflow.authority_granted' &&
    row.resource_id === renewed.id && row.result === 'success'));
  assert.equal(audit.resume.filter(row => row.action === 'schedule.updated' &&
    row.resource_id === held.schedule_id && row.result === 'success' && row.actor_type === 'user').length, 1);
}
