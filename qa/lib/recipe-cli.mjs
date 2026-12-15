// The CLI reports rejected runs on stderr. Never include free text or input in a parse error.
const codes = new Set([
  'approval_required', 'execution_authority_required', 'execution_authority_exhausted',
  'execution_boundary_exhausted', 'execution_boundary_mismatch', 'authority_permission_denied',
  'workflow_version_not_active', 'workflow_not_found', 'execution_not_found',
  'workflow_destination_missing', 'invalid_input', 'validation_error', 'unauthorized',
  'forbidden', 'not_found', 'conflict', 'rate_limited', 'internal_error',
  'execution_authority_changed', 'execution_authority_expired', 'execution_authority_revoked',
  'workspace_approval_required', 'workflow_archived', 'connector_environment_mismatch',
  'prepared_credential_unavailable', 'unprocessable_entity', 'bad_request',
]);

function failureReason(stderr) {
  const line = /^error: (.*)$/m.exec(stderr)?.[1];
  if (line === undefined) return stderr.trim() ? 'unknown stderr=other' : 'unknown stderr=empty';
  const code = /^([a-z_]+):/.exec(line)?.[1];
  if (!code) return 'unknown stderr=uncoded';
  return codes.has(code) ? code : 'unknown stderr=unrecognized-code';
}

export class RecipeCliError extends Error {}

export function recipeJson(args, result) {
  const operation = args[0] === 'workflows' ? 'workflow-run' : 'execution-read';
  if (!Number.isInteger(result.status)) {
    throw new RecipeCliError(operation + ' abnormal-exit');
  }
  try {
    return JSON.parse(result.stdout ?? '');
  } catch {
    const output = result.stdout?.trim() ? 'invalid-json' : 'empty';
    const reason = failureReason(result.stderr ?? '');
    throw new RecipeCliError(operation + ' exit=' + result.status + ' stdout=' + output + ' reason=' + reason);
  }
}
