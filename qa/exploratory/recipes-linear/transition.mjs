import assert from 'node:assert/strict';
import {product, ProductDiscrepancy} from '../../lib/recipe-approval.mjs';
import {mutations} from './verdict.mjs';

// Each change needs a standing grant or its own one-time decision for the reviewed version.
function approved(entry) {
  if (entry.authority_id) return true;
  const proof = entry.one_time_approval;
  return proof?.decision_status === 200 && Boolean(proof.execution_id) &&
    proof.workflow_version_id === entry.workflow?.version_id;
}

export async function transitionIssue(row, target, { state, external, execute }) {
  const before = (await state()).issues;
  const initial = await external(target.id);
  assert.equal(initial.id, target.id);
  assert.equal(initial.identifier, target.identifier);
  assert.equal(initial.state.name, 'Todo');
  assert.equal(before.filter(issue => issue.id === target.id).length, 1);
  const transitions = [];
  let previous = before;
  row.actual = { initial, transitions };
  for (const [stateId, name] of [['state-started', 'In Progress'], ['state-done', 'Done']]) {
    const input = { issue_id: target.id, changes: { stateId } };
    const entry = await execute(input);
    const reopened = await external(target.id);
    transitions.push(reopened);
    const expected = before.map(issue => issue.id === target.id ? { ...issue, stateId } : issue);
    if (entry.discrepancy) throw new ProductDiscrepancy(entry.discrepancy.stage + ': ' + entry.discrepancy.message);
    if (entry.result !== 'executed') {
      const after = (await state()).issues;
      if (!entry.authority_id && !entry.one_time_approval?.approval_clicked) product(() => {
        assert.equal(mutations(entry.provider_calls).length, 0, 'the provider was called without an approval');
        assert.deepEqual(reopened, transitions.at(-2) ?? initial);
        assert.deepEqual(after, previous);
      });
      throw new Error('the update stopped at ' + (entry.diagnostic?.stage ?? 'an unknown step') + ': ' +
        (entry.diagnostic?.code ?? entry.diagnostic?.message ?? 'no diagnostic'));
    }
    assert.equal(entry.slot, 'released');
    assert.ok(approved(entry), 'the change has no approval');
    const after = (await state()).issues;
    product(() => {
      const writes = mutations(entry.provider_calls);
      assert.equal(writes.length, 1);
      const [call] = writes;
      assert.deepEqual(call.request.variables, { id: target.id, input: { stateId } });
      assert.equal(call.status, 200);
      assert.equal(call.response.errors, undefined);
      const { issue, success } = call.response.data.issueUpdate;
      assert.equal(success, true);
      assert.equal(issue.id, target.id);
      assert.equal(issue.identifier, target.identifier);
      assert.equal(issue.title, initial.title);
      assert.equal(issue.state.id, stateId);
      assert.equal(issue.state.name, name);
      assert.equal(issue.url, 'https://tracker.example.test/issue/' + target.identifier);
      assert.deepEqual(reopened, { ...initial, state: { ...reopened.state, id: stateId, name } });
      assert.deepEqual(after, expected);
    });
    previous = expected;
  }
}
