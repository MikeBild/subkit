import {
  CONVERSATION_EXISTS,
  CORRELATION_KEY_CONFLICT,
  type CorrelationRequest,
  conversationByCorrelationKey,
  correlationConflictReason,
} from "../../../conversations/public/lifecycle.ts";
import type { Db } from "../../../db/index.ts";
import { HttpError } from "../../errors.ts";

export async function correlationRefusal(
  db: Db,
  owner: { tenant_id: string; id: string },
  key: string | undefined,
  requested: CorrelationRequest,
): Promise<HttpError | null> {
  if (!key) return null;
  const existing = await conversationByCorrelationKey(db, {
    tenant_id: owner.tenant_id,
    owner_id: owner.id,
    correlation_key: key,
  });
  if (!existing) return null;
  const reason = correlationConflictReason(existing, requested);
  const details = {
    conversation_id: existing.conversation_id,
    correlation_key: key,
    status: existing.status,
    target_workflow_id: existing.target_workflow_id,
    target_connector_id: existing.target_connector_id,
  };
  if (reason)
    return new HttpError(
      409,
      CORRELATION_KEY_CONFLICT,
      `correlation_key "${key}" already belongs to conversation ${existing.conversation_id}, and ${reason}.`,
      {
        hint: "Continue that conversation as it is, or use a different correlation_key for separate work.",
        details,
      },
    );
  return new HttpError(
    409,
    CONVERSATION_EXISTS,
    `correlation_key "${key}" already belongs to conversation ${existing.conversation_id}; nothing was created.`,
    {
      hint: `Send the message to POST /v1/conversations/${existing.conversation_id}/messages to continue it.`,
      details,
    },
  );
}
