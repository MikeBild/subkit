import assert from 'node:assert/strict';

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
    if (entry.result !== 'executed') {
      assert.equal(entry.provider_calls.length, 0);
      assert.deepEqual(reopened, transitions.at(-2) ?? initial);
      assert.deepEqual((await state()).issues, previous);
      assert.fail('Original update did not execute');
    }
    assert.equal(entry.slot, 'released');
    assert.ok(entry.authority_id);
    assert.equal(entry.provider_calls.length, 1);
    const [call] = entry.provider_calls;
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
    assert.deepEqual((await state()).issues, expected);
    previous = expected;
  }
}
