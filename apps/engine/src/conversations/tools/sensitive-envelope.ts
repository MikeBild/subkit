import type { ToolResult } from "./index.ts";

export const SENSITIVE_EXECUTION_UNSUPPORTED = "sensitive_execution_unsupported";

export const SENSITIVE_LIVE_VERIFICATION_HANDOFF =
  "Live verification of a sensitive workflow happens in the Cockpit by the signed-in person; chat checks only its structure.";

export const SCHEMA_ONLY_NOTE = "Structure checked, content not checked.";

export const SENSITIVE_OUTCOME_NOTE =
  "This execution carries sensitive data, so step contents, previews and scope shapes are withheld. `outcome` is the recorded failure structure: failed step and kind, cause class, error code, model schema violations (path and rule), step counts. Name that recorded cause in plain language and the next step. If `outcome` records no cause, say the cause is not visible in chat; do not speculate about another cause.";

const SENSITIVE_UNSUPPORTED_NEXT_ACTIONS = ["inspect_workflow_draft", "validate_draft"];

export function sensitiveExecutionUnsupported(message?: string): ToolResult {
  const text = message
    ? `${message} ${SENSITIVE_LIVE_VERIFICATION_HANDOFF}`
    : `Sensitive execution data never enters chat. ${SENSITIVE_LIVE_VERIFICATION_HANDOFF}`;
  return {
    ok: false,
    error_code: SENSITIVE_EXECUTION_UNSUPPORTED,
    message: text,
    next_best_actions: [...SENSITIVE_UNSUPPORTED_NEXT_ACTIONS],
    data: {
      error_code: SENSITIVE_EXECUTION_UNSUPPORTED,
      content_withheld: true,
      message: text,
      next_best_actions: [...SENSITIVE_UNSUPPORTED_NEXT_ACTIONS],
      handoff: SENSITIVE_LIVE_VERIFICATION_HANDOFF,
    },
  };
}
