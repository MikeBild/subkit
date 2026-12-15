import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RecipeCliError, recipeJson } from './recipe-cli.mjs';

const run = ['workflows', 'run', 'private-input'];
for (const status of [0, 1]) {
  test('preserves measured JSON on exit ' + status, () => {
    const value = { execution_id: 'sample', status: status ? 'failed' : 'succeeded' };
    assert.deepEqual(recipeJson(run, {status, stdout: JSON.stringify(value)}), value);
  });
}

test('rejected run exposes only the known reason', () => {
  assert.throws(() => recipeJson(run, {
    status: 4, stdout: '', stderr: 'error: approval_required: private-message\n  trace: private-id',
  }), { name: 'Error', message: 'workflow-run exit=4 stdout=empty reason=approval_required' });
});

test('rejects invalid readback without reflecting output, unknown code or parser text', () => {
  assert.throws(() => recipeJson(['executions','get'], {
    status: 0, stdout: 'private-value', stderr: 'error: private_code: private-message',
  }), { message: 'execution-read exit=0 stdout=invalid-json reason=unknown' });
});

test('no normal exit cannot yield a valid receipt', () => {
  assert.throws(() => recipeJson(run, { status: null, stdout: '{}' }), RecipeCliError);
});
