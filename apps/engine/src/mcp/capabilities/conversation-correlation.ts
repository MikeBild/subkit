export interface CorrelatedConversation {
  conversation_id: string;
  title: string | null;
  status: "active" | "awaiting_input" | "committed";
  target_workflow_id: string | null;
  target_connector_id: string | null;
}

export interface OpenConversation {
  conversation_id: string;
  title: string | null;
  status: "active" | "awaiting_input";
  updated_at: string;
}

export const CORRELATION_KEY_MAX_LENGTH = 200;
export const CORRELATION_KEY_CONFLICT = "correlation_key_conflict";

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

export function correlationConflict(
  existing: CorrelatedConversation,
  key: string,
  requested: CorrelationRequest,
) {
  const reason = differs(existing.target_workflow_id, requested.workflow_id)
    ? "it is about another workflow"
    : differs(existing.target_connector_id, requested.connector_id)
      ? "it is about another connector"
      : requested.intake_item_ids?.length
        ? "collected clips can only be attached when a conversation starts"
        : null;
  if (!reason) return null;
  return {
    code: CORRELATION_KEY_CONFLICT,
    message: `Not started: correlation_key "${key}" already belongs to conversation ${existing.conversation_id}, and ${reason}. Continue that conversation as it is, or use a different correlation_key for this separate piece of work.`,
    conversation_id: existing.conversation_id,
    correlation_key: key,
    existing_workflow_id: existing.target_workflow_id,
    existing_connector_id: existing.target_connector_id,
  };
}

export function awaitingAnswerReply(existing: CorrelatedConversation, key: string) {
  return {
    conversation_id: existing.conversation_id,
    correlation_key: key,
    resumed: true,
    message_appended: false,
    status: "awaiting_input",
    message:
      "This conversation is waiting for an answer to its open question, so your message was not added. Read the question with conversation_get, answer it with conversation_respond_elicitation, then send your message with conversation_append.",
    next_best_actions: ["conversation_get", "conversation_respond_elicitation"],
  };
}

export function turnInProgressReply(existing: CorrelatedConversation, key: string) {
  return {
    code: "conversation_turn_in_progress",
    conversation_id: existing.conversation_id,
    correlation_key: key,
    resumed: true,
    message_appended: false,
    message:
      "This conversation is still answering an earlier message, so your message was not added. Poll it with conversation_get and send your message with conversation_append once it is done. Do not start a new conversation for it.",
    poll_with: "conversation_get",
    poll_arg: { conversation_id: existing.conversation_id },
  };
}

export function openConversationHint(open: readonly OpenConversation[], createdId: string) {
  const others = open.filter((row) => row.conversation_id !== createdId);
  if (others.length === 0) return null;
  return {
    notice:
      "You already have open conversations about this workflow. If this message continues one of them, use conversation_append there next time, and pass a correlation_key so later starts return to the same conversation.",
    conversations: others.map((row) => ({
      conversation_id: row.conversation_id,
      title: row.title,
      status: row.status,
    })),
  };
}

export function withResumed<T extends { content: Array<{ type: "text"; text: string }> }>(
  result: T,
  key: string,
): T {
  const [first, ...rest] = result.content;
  if (!first) return result;
  try {
    const body: unknown = JSON.parse(first.text);
    if (!body || typeof body !== "object" || Array.isArray(body)) return result;
    return {
      ...result,
      content: [
        {
          ...first,
          text: JSON.stringify({ ...body, resumed: true, correlation_key: key }),
        },
        ...rest,
      ],
    };
  } catch {
    return result;
  }
}

interface ToolResult {
  isError: boolean;
  content: Array<{ type: "text"; text: string }>;
}

const TURN_IN_PROGRESS = "conversation_turn_in_progress";

function isTurnInProgress(result: ToolResult): boolean {
  const text = result.content[0]?.text ?? "";
  if (text.startsWith(TURN_IN_PROGRESS)) return true;
  try {
    const body: unknown = JSON.parse(text);
    return (
      typeof body === "object" &&
      body !== null &&
      (body as { code?: unknown }).code === TURN_IN_PROGRESS
    );
  } catch {
    return false;
  }
}

function jsonResult(isError: boolean, body: unknown): ToolResult {
  return { isError, content: [{ type: "text", text: JSON.stringify(body) }] };
}

export async function resumeCorrelated<T extends ToolResult>(p: {
  existing: CorrelatedConversation;
  key: string;
  requested: CorrelationRequest;
  append: () => Promise<T>;
}): Promise<T | ToolResult> {
  const conflict = correlationConflict(p.existing, p.key, p.requested);
  if (conflict) return jsonResult(true, conflict);
  if (p.existing.status === "awaiting_input")
    return jsonResult(false, awaitingAnswerReply(p.existing, p.key));
  try {
    const appended = await p.append();
    if (appended.isError && isTurnInProgress(appended))
      return jsonResult(true, turnInProgressReply(p.existing, p.key));
    return withResumed(appended, p.key);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === TURN_IN_PROGRESS)
      return jsonResult(true, turnInProgressReply(p.existing, p.key));
    throw error;
  }
}
