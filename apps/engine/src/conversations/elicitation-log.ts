import { AuditAction, type AuditActionValue } from "../audit/index.ts";
import { logger } from "../logging/index.ts";
import type { ElicitationStatus } from "./core/elicitation-status.ts";
import { interpretConfirmDecision } from "./tools/ask-user/interpret-confirm.ts";

export function elicitationRequestedAction(tool_name: string): AuditActionValue {
  return tool_name === "ask_user_confirm"
    ? AuditAction.APPROVAL_REQUESTED
    : AuditAction.ELICITATION_REQUESTED;
}

export function elicitationDecidedAction(
  status: ElicitationStatus,
  tool_name: string,
  output: unknown,
): AuditActionValue {
  if (status === "timeout") return AuditAction.ELICITATION_EXPIRED;
  if (tool_name === "ask_user_confirm")
    return status === "resolved" && interpretConfirmDecision(output) !== "declined"
      ? AuditAction.APPROVAL_APPROVED
      : AuditAction.APPROVAL_REJECTED;
  return status === "resolved"
    ? AuditAction.ELICITATION_ANSWERED
    : AuditAction.ELICITATION_CANCELLED;
}

export function logElicitationRequested(tool_name: string, ctx: Record<string, unknown>): void {
  logger.info({ module: "conversation", action: elicitationRequestedAction(tool_name), ...ctx });
}

export function logElicitationDecided(
  status: ElicitationStatus,
  tool_name: string,
  output: unknown,
  ctx: Record<string, unknown>,
): void {
  const action = elicitationDecidedAction(status, tool_name, output);
  const entry = { module: "conversation", action, ...ctx };
  if (action === AuditAction.APPROVAL_REJECTED) logger.warn(entry);
  else logger.info(entry);
}

export function elicitationRequestMetadata(p: {
  tool_name: string;
  summary: string;
  conversation_id: string;
  input: unknown;
}): Record<string, unknown> {
  return {
    tool_name: p.tool_name,
    summary: p.summary,
    conversation_id: p.conversation_id,
    ...(p.tool_name === "ask_user_confirm"
      ? { confirmation_kind: (p.input as { kind?: string })?.kind ?? "generic" }
      : {}),
  };
}
