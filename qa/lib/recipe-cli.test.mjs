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
  }), { message: 'execution-read exit=0 stdout=invalid-json reason=unknown stderr=unrecognized-code' });
});

test('reports only fixed admission and validation codes from the CLI error line', () => {
  for (const code of [
    'execution_authority_changed', 'execution_authority_expired', 'execution_authority_revoked',
    'workspace_approval_required', 'workflow_archived', 'connector_environment_mismatch',
    'prepared_credential_unavailable', 'unprocessable_entity', 'bad_request',
  ]) {
    assert.throws(() => recipeJson(run, {
      status: 1, stdout: '', stderr: 'error: ' + code + ': private-message\n  hint: private-input',
    }), { message: 'workflow-run exit=1 stdout=empty reason=' + code });
  }
});

test('classifies unknown stderr without copying values or trusting subsequent error lines', () => {
  for (const [stderr, shape] of [
    [undefined, 'empty'], [' \n', 'empty'], ['private-message', 'other'],
    ['error: private-message\nerror: approval_required: private', 'uncoded'],
    ['error: private_code: private-message\nerror: approval_required: private', 'unrecognized-code'],
  ]) {
    assert.throws(() => recipeJson(run, {status: 1, stdout: '', stderr}),
      { message: 'workflow-run exit=1 stdout=empty reason=unknown stderr=' + shape });
  }
});

test('no normal exit cannot yield a valid receipt', () => {
  assert.throws(() => recipeJson(run, { status: null, stdout: '{}' }), RecipeCliError);
});

test('prepared refusals keep only fixed states and environments from the first line', () => {
  const reason = 'prepared_credential_unavailable';
  for (const [message, suffix] of [
    ['Connector "private-name" in dev does not exist; add it before this workflow can run.', ' detail=missing environment=dev'],
    ['Connector "private-name" in prod is disabled; enable it before this workflow can run.', ' detail=disabled environment=prod'],
    ['Connector "private-name" in dev must be reconnected before this workflow can run.', ' detail=needs_reauth environment=dev'],
    ['Connector "private-name" in dev has no usable credential; connect it before this workflow can run.', ' detail=credential_unavailable environment=dev'],
    ['This workflow references more connectors than one run can prepare.', ' detail=too_many_references'],
    ['Connector "private-name" in private is disabled; enable it before this workflow can run.', ''],
    ['private\nConnector "private-name" in dev must be reconnected before this workflow can run.', ''],
    ['Connector "private-name" in dev must be reconnected before this workflow can run. private', ''],
  ]) {
    assert.throws(() => recipeJson(run, {
      status: 1, stdout: '', stderr: 'error: ' + reason + ': ' + message + '\n  trace: private-id',
    }), {message: 'workflow-run exit=1 stdout=empty reason=' + reason + suffix});
  }
});
