import type { FailureFacts, FailureRemedyKind } from "@/lib/failure-remedy";
import {
  absolute,
  attentionHref,
  chatNewHref,
  connectorHref,
  connectorsHref,
  peopleHref,
  settingsHref,
  workflowAutomationHref,
} from "./links";
import { loginHref } from "./login-href";

const AI_ACCESS_CODES: ReadonlySet<string> = new Set([
  "ai_access_missing",
  "llm_key_required",
  "llm_key_rejected",
  "llm_access_not_stored",
  "llm_provider_quota_exhausted",
  "llm_spend_limit_reached",
]);

export function failureRemedyHref(
  kind: Exclude<FailureRemedyKind, "retry">,
  facts: FailureFacts,
  prompt: string,
): string {
  switch (kind) {
    case "sign_in":
      return loginHref();
    case "reconnect":
      return absolute(
        facts.connectorId
          ? `${connectorHref(facts.connectorId)}#connector-credentials`
          : connectorsHref({ health: "not_ok" }),
      );
    case "grant":
      return absolute(
        facts.workflowId ? workflowAutomationHref(facts.workflowId) : attentionHref(),
      );
    case "chat":
      return absolute(
        chatNewHref({ prompt, workflowId: facts.workflowId, connectorId: facts.connectorId }),
      );
    case "admin":
      return absolute(
        facts.code && AI_ACCESS_CODES.has(facts.code)
          ? settingsHref(null, { area: "ai" })
          : peopleHref(),
      );
    case "new_conversation":
      return absolute(chatNewHref());
  }
}
