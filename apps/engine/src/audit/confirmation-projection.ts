import { CONFIRM_PROMPT_KINDS } from "../conversations/tools/ask-user/confirm-kinds.ts";
import type { AuditEntry } from "./types.ts";

export function confirmationDetails(entry: AuditEntry): Record<string, string> {
  if (!["approval.requested", "tool_policy.confirmation_required"].includes(entry.action))
    return {};
  const kind = CONFIRM_PROMPT_KINDS.find((kind) => kind === entry.metadata.confirmation_kind);
  return {
    ...(kind ? { confirmation_kind: kind } : {}),
    ...(entry.metadata.resolver_reason === "held_writes" ? { resolver_reason: "held_writes" } : {}),
  };
}
