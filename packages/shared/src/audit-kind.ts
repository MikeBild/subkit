import { z } from "zod";

export const AUDIT_KINDS = ["approval", "run", "change", "created", "error", "access"] as const;
export const AuditKindSchema = z.enum(AUDIT_KINDS);
export type AuditKind = z.infer<typeof AuditKindSchema>;

const ERROR_VERB =
  /(^|_)(failed|lost|refused|denied|credential_rejected|rate_limited|brute_force_detected|drift|uncertain|stale|refusal|boundary_refused|risk_signal_raised|failed_verification|crash_recovered|token_rejected)$/;
const APPROVAL_SUBJECT = /^(approval|elicitation|local_confirmation|pair_approval|consent)\b/;
const APPROVAL_VERB =
  /(^|_)(granted|approved|rejected|declined|confirmed|answered|authority_inherited|external_approval_used|external_approvals_changed|skipped_by_policy|confirmation_skipped|confirmation_required|approval_policy_changed|approval_classes_changed|mcp_change_approvals_changed|confirm_collapsed_mcp|local_command_confirmed|redeemed|withdrawn)$/;
const RUN_SUBJECT =
  /^(execution|task_run|hosted_work|run|agent_session|conversation_turn|tool_call|mcp_tool_call|conversation_tool_call|execution_offload)\b/;
const RUN_VERB =
  /(^|_)(started|completed|finished|resumed|triggered|fired|invoked|invocation|aborted|abort_requested|queued|replayed|auto_retried|dry_run_requested|dry_run_transform|run_created|run_completed|run_failed|admitted|result_ready|call_succeeded|waiting|probe_connector|tested|startup|stop|occurrence_claimed|occurrence_restored)$/;
const CREATED_VERB =
  /(^|_)(created|registered|installed|imported|invited|issued|added|enrolled|initialized|generated|forked|proposed|captured|uploaded|upload_received|discovered|allowed|published|saved|staged|linked|bound|recorded|collected|synthesized|candidates_synthesized|code_issued|subscription_upserted)$/;
const ACCESS_VERB =
  /(^|_)(read|downloaded|viewed|screenshot_viewed|login|logged_in|logout|logged_out|used|token_used|revealed|exported|listed|logs_tailed|tenant_switched|inbox_read|inbox_unread|integrations_read|version_read|drift_read|token_exchanged|token_refreshed|refreshed|skill_loaded|memory_injected|answer_cited)$/;

export function auditKindOf(action: string, result = "success"): AuditKind {
  if (result !== "success") return "error";
  const dot = action.lastIndexOf(".");
  const subject = dot === -1 ? "" : action.slice(0, dot);
  const verb = dot === -1 ? action : action.slice(dot + 1);
  if (ERROR_VERB.test(verb)) return "error";
  if (APPROVAL_SUBJECT.test(subject) || APPROVAL_VERB.test(verb)) return "approval";
  if (RUN_SUBJECT.test(subject) || RUN_VERB.test(verb)) return "run";
  if (ACCESS_VERB.test(verb)) return "access";
  if (CREATED_VERB.test(verb)) return "created";
  return "change";
}
