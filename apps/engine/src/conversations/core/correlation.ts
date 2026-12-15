export interface CorrelatedConversation {
  conversation_id: string;
  title: string | null;
  status: "active" | "awaiting_input" | "committed";
  target_workflow_id: string | null;
  target_connector_id: string | null;
}

export const CORRELATION_KEY_MAX_LENGTH = 200;
export const CORRELATION_KEY_CONFLICT = "correlation_key_conflict";
export const CONVERSATION_EXISTS = "conversation_exists";

export type CorrelationKeyResult =
  | { ok: true; key: string | null }
  | { ok: false; message: string };

export function normalizeCorrelationKey(raw: string | undefined): CorrelationKeyResult {
  if (raw === undefined) return { ok: true, key: null };
  const key = raw.trim();
  if (!key) return { ok: false, message: "correlation_key must not be empty" };
  if (key.length > CORRELATION_KEY_MAX_LENGTH)
    return {
      ok: false,
      message: `correlation_key must be at most ${CORRELATION_KEY_MAX_LENGTH} characters`,
    };
  if (/\p{Cc}/u.test(key))
    return { ok: false, message: "correlation_key must not contain control characters" };
  return { ok: true, key };
}

export interface CorrelationRequest {
  workflow_id?: string | undefined;
  connector_id?: string | undefined;
  intake_item_ids?: readonly string[] | undefined;
}

function differs(stored: string | null, requested: string | undefined): boolean {
  return requested !== undefined && stored !== null && stored !== requested;
}

export function correlationConflictReason(
  existing: CorrelatedConversation,
  requested: CorrelationRequest,
): string | null {
  if (differs(existing.target_workflow_id, requested.workflow_id))
    return "it is about another workflow";
  if (differs(existing.target_connector_id, requested.connector_id))
    return "it is about another connector";
  if (requested.intake_item_ids?.length)
    return "collected clips can only be attached when a conversation starts";
  return null;
}
