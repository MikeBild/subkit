const REVIEW_ERROR_STATUS: Record<string, number> = {
  authority_permission_denied: 403,
  csrf_rejected: 403,
  human_session_required: 401,
  workflow_review_forbidden: 403,
  workflow_review_not_found: 404,
  workflow_review_stale: 409,
  scrape_acknowledgment_required: 409,
  pair_approval_required: 422,
  conversation_not_found: 404,
  review_elicitation_unavailable: 410,
  card_expired: 410,
  workflow_draft_unavailable: 422,
  workflow_review_authority_unavailable: 422,
  workflow_review_actions_invalid: 422,
  destructive_skill_confirmation_required: 422,
  invalid_definition: 422,
  slug_conflict: 422,
  workflow_review_save_failed: 422,
  mcp_tool_changed: 422,
  mcp_tool_unavailable: 422,
  workflow_review_expired: 410,
  pair_schedule_unsupported: 422,
  authority_window_invalid: 422,
  authority_effect_unbound: 422,
  workflow_not_ready: 422,
  preview_failed: 422,
  no_prior_approval: 422,
  warnings_unacknowledged: 422,
  partial_success_not_acknowledged: 422,
  no_meaningful_change: 422,
  playground_no_persist: 422,
  sensitive_save_override_forbidden: 403,
  run_input_unavailable: 422,
};

export class WorkflowReviewError extends Error {
  readonly status: number;
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WorkflowReviewError";
    this.status = REVIEW_ERROR_STATUS[code] ?? 422;
  }
}

export function fail(code: string, message: string): never {
  throw new WorkflowReviewError(code, message);
}
