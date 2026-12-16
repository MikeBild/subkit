const statuses = ['running', 'queued', 'succeeded', 'failed', 'skipped', 'aborted', 'timed_out', 'uncertain'];
const errors = ['model_output_invalid', 'model_output_schema_invalid', 'model_output_truncated',
  'model_provider_error', 'model_declined', 'model_step_timeout', 'llm_spend_limit_reached',
  'llm_budget_exceeded', 'execution_authority_exhausted', 'authority_effect_unbound',
  'ai_access_required', 'llm_provider_error', 'llm_unreachable', 'internal_error'];
const label = (value, allowed) => value == null ? 'none' : allowed.includes(value) ? value : 'other';
export function timeoutSummary(execution, rows, events) {
  const output = ['execution=' + label(execution?.status, statuses) + ' error=' + label(execution?.error?.code, errors)];
  for (const row of rows.slice(0, 6)) {
    output.push('step=' + label(row.key, ['prepare', 'ask', 'finished', 'control']) +
      ' status=' + label(row.status, statuses) + ' error=' + label(row.code, errors));
  }
  const known = ['probe', 'responses', 'chat', 'different_model', 'stream', 'missing_marker', 'unsupported', 'invalid', 'oversize'];
  output.push('provider=' + events.slice(-10).map(e => label(e, known)).join(','));
  return output.join('\n');
}
