import type { components } from "@cli-core/engine-api/openapi";
import { createSseParser } from "@shared/sse.ts";
import { finalRunCardReply, type OpenQuestion, typedReply } from "@shared/typed-reply.ts";
import { cockpitApiHref } from "@/app/installation-context";
import { apiCall } from "./call";
import { tenantContextHeaders } from "./tenant-context";
import { ApiError, apiRequest, csrfHeaders, failure } from "./transport";

export {
  ApiError,
  apiRequest,
  apiText,
  apiUpload,
  BOOTSTRAP_TIMEOUT_MS,
  bootstrap,
  bootstrapLimits,
  noticeSessionExpiry,
  onSessionExpired,
  type RequestLimits,
  retryQuery,
} from "./transport";

export type Bootstrap = components["schemas"]["CockpitBootstrapResponse"];
export type Conversation = components["schemas"]["Conversation"];
export type ConversationDetail = components["schemas"]["ConversationDetail"];
export type ConversationList = components["schemas"]["ConversationListResponse"];
type ConversationRun = components["schemas"]["ConversationRunOutcome"];
export type UiMessage = components["schemas"]["UIMessage"];
export type ConversationReference = components["schemas"]["ConversationReference"];

export const OWN_CONVERSATIONS = {
  owner: "me",
  owner_kind: "user",
  sort: "updated_at",
  order: "desc",
} as const;

export function listConversations(): Promise<ConversationList> {
  const params = new URLSearchParams({ ...OWN_CONVERSATIONS, limit: "100" });
  return apiRequest(`/v1/conversations?${params}`);
}

export interface ConversationsAboutTarget {
  workflow_id?: string;
  connector_id?: string;
  skill_id?: string;
  knowledge_source_id?: string;
}

export function conversationsAboutQuery(
  target: ConversationsAboutTarget,
  limit = 8,
): URLSearchParams {
  const params = new URLSearchParams({
    owner_kind: "user",
    limit: String(limit),
    sort: "updated_at",
    order: "desc",
  });
  if (target.workflow_id) params.set("target_workflow_id", target.workflow_id);
  if (target.connector_id) params.set("target_connector_id", target.connector_id);
  if (target.skill_id) params.set("referenced_skill_id", target.skill_id);
  if (target.knowledge_source_id) {
    params.set("referenced_knowledge_source_id", target.knowledge_source_id);
  }
  return params;
}

export function listConversationsAbout(
  target: ConversationsAboutTarget,
  limit = 8,
): Promise<ConversationList> {
  return apiRequest(`/v1/conversations?${conversationsAboutQuery(target, limit)}`);
}

export function ownConversationsAboutWorkflowQuery(
  workflowId: string,
  limit = 20,
): URLSearchParams {
  return new URLSearchParams({
    ...OWN_CONVERSATIONS,
    target_workflow_id: workflowId,
    task_runs: "exclude",
    hidden: "exclude",
    limit: String(limit),
  });
}

export function listOwnConversationsAboutWorkflow(workflowId: string): Promise<ConversationList> {
  return apiRequest(`/v1/conversations?${ownConversationsAboutWorkflowQuery(workflowId)}`);
}

export function setConversationHidden(id: string, hidden: boolean): Promise<Conversation> {
  return apiCall("post", hidden ? "/v1/conversations/{id}/hide" : "/v1/conversations/{id}/unhide", {
    path: { id },
  });
}

export function deleteConversation(id: string): Promise<{ id: string; deleted: true }> {
  return apiCall("delete", "/v1/conversations/{id}", { path: { id } });
}

export function setConversationShared(id: string, shared: boolean): Promise<Conversation> {
  return apiRequest(`/v1/conversations/${encodeURIComponent(id)}/${shared ? "share" : "unshare"}`, {
    method: "POST",
    body: JSON.stringify({ confirm: true }),
  });
}

export function getConversation(id: string): Promise<ConversationDetail> {
  return apiRequest(`/v1/conversations/${encodeURIComponent(id)}`);
}

type ConversationStreamEvent = { type: string; [key: string]: unknown };

async function streamConversation(
  path: string,
  body: Record<string, unknown>,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  const headers = new Headers({
    accept: "text/event-stream",
    "content-type": "application/json",
    "x-subkit-client": "cockpit",
  });
  for (const [key, value] of Object.entries(csrfHeaders())) headers.set(key, value);
  for (const [key, value] of Object.entries(tenantContextHeaders())) headers.set(key, value);
  const response = await fetch(cockpitApiHref(path), {
    method: "POST",
    credentials: "same-origin",
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    const errorBody = await response.json().catch(() => null);
    throw failure(response.status, errorBody, response.headers.get("x-trace-id"));
  }
  if (response.headers.get("content-type")?.includes("application/json")) {
    const replay = (await response.json().catch(() => null)) as {
      outcome?: ConversationRun | null;
      card?: { state?: string };
    } | null;
    if (replay?.outcome) return replay.outcome;
    throw new ApiError(
      409,
      { code: cardRefusalCode(replay?.card?.state), message: "The card was already answered." },
      response.headers.get("x-trace-id"),
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parse = createSseParser();
  let outcome: ConversationRun | null = null;
  let refusedCard: string | null = null;
  const pathId = path.match(/^\/v1\/conversations\/([^/]+)/)?.[1];
  let expectedId = pathId ? decodeURIComponent(pathId) : null;
  while (true) {
    const { done, value } = await reader.read();
    for (const frame of parse(decoder.decode(value, { stream: !done }))) {
      const eventName = frame.event;
      const data = frame.data;
      if (!data) continue;
      const parsed = JSON.parse(data) as ConversationStreamEvent;
      const recordId = (parsed.conversation as { id?: unknown } | undefined)?.id;
      const eventId =
        typeof parsed.conversation_id === "string"
          ? parsed.conversation_id
          : typeof recordId === "string"
            ? recordId
            : null;
      if (eventId && expectedId && eventId !== expectedId) {
        await reader.cancel();
        throw new ApiError(
          409,
          {
            code: "conversation_stream_mismatch",
            message:
              "The response does not belong to this conversation. Reload the conversation before continuing.",
          },
          response.headers.get("x-trace-id"),
        );
      }
      if (eventName === "conversation_started" && eventId) expectedId = eventId;
      if (eventName === "outcome") {
        outcome = { ...parsed, events: [] } as unknown as ConversationRun;
      } else if (eventName === "error")
        throw new ApiError(
          parsed.code === "conversation_turn_in_progress" ? 409 : 500,
          parsed,
          response.headers.get("x-trace-id"),
        );
      else if (eventName === "conversation_started")
        onEvent?.({ ...parsed, type: "conversation_started" });
      else {
        if (parsed.type === "data_part" && parsed.data_type === "card") {
          const state = (parsed.payload as { state?: unknown } | undefined)?.state;
          refusedCard = typeof state === "string" ? state : refusedCard;
        }
        onEvent?.(parsed);
      }
    }
    if (done) break;
  }
  if (!outcome && refusedCard)
    throw new ApiError(
      409,
      { code: cardRefusalCode(refusedCard), message: "The card is no longer open." },
      null,
    );
  if (!outcome)
    throw new ApiError(500, { message: "Conversation stream ended without an outcome" }, null);
  return outcome;
}

const CARD_REFUSALS: Readonly<Record<string, string>> = {
  fulfilled: "card_already_answered",
  superseded: "card_superseded",
  expired: "card_expired",
  cancelled: "card_cancelled",
};

export function cardRefusalCode(state: string | undefined): string {
  return (state && CARD_REFUSALS[state]) || "card_busy";
}

export type CardActBody = {
  action: "answer" | "cancel" | "send" | "dismiss";
  output?: unknown;
};

export function cardActPath(conversationId: string, cardId: string): string {
  return `/v1/conversations/${encodeURIComponent(conversationId)}/cards/${encodeURIComponent(cardId)}/act`;
}

function actOnCardStream(
  conversationId: string,
  cardId: string,
  body: CardActBody,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  return streamConversation(cardActPath(conversationId, cardId), body, onEvent);
}

function withReferences(references?: readonly ConversationReference[]) {
  return references && references.length > 0 ? { references } : {};
}

export type ConversationTarget = {
  workflow_id?: string;
  connector_id?: string;
  execution_id?: string;
};

type SendConversationTurnInput = {
  message: string;
  references?: readonly ConversationReference[];
} & (
  | {
      conversationId: string;
      target?: never;
      pendingElicitation?: (OpenQuestion & { id: string }) | null;
    }
  | {
      conversationId?: null;
      target?: ConversationTarget;
      intake_item_ids?: readonly string[];
    }
);

export async function sendConversationTurn(
  input: SendConversationTurnInput,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  if (input.conversationId) {
    const path = `/v1/conversations/${encodeURIComponent(input.conversationId)}`;
    const finalRun = input.pendingElicitation
      ? finalRunCardReply(input.pendingElicitation, input.message)
      : null;
    const reply =
      input.pendingElicitation && !finalRun
        ? typedReply(input.pendingElicitation, input.message)
        : null;
    if (input.pendingElicitation && reply?.kind === "refused") {
      throw new ApiError(
        409,
        {
          code: "pending_elicitation_secret",
          message: "The open form asks for a secret; enter it in the form.",
        },
        null,
      );
    }
    if (input.pendingElicitation && reply?.kind === "answer") {
      return respondToChatElicitation(
        input.conversationId,
        input.pendingElicitation.id,
        reply.output,
        onEvent,
      );
    }
    try {
      return await streamConversation(
        `${path}/messages`,
        { message: input.message, ...withReferences(input.references) },
        onEvent,
      );
    } catch (error) {
      const typed = finalRun
        ? null
        : engineTypedAnswer(error, input.pendingElicitation?.id ?? null);
      if (!typed) throw error;
      return actOnCardStream(
        input.conversationId,
        typed.cardId,
        { action: "answer", output: typed.output },
        onEvent,
      );
    }
  }
  return streamConversation(
    "/v1/conversations",
    {
      initial_message: input.message,
      ...input.target,
      ...("intake_item_ids" in input && input.intake_item_ids?.length
        ? { intake_item_ids: input.intake_item_ids }
        : {}),
      ...withReferences(input.references),
    },
    onEvent,
  );
}

export function engineTypedAnswer(
  error: unknown,
  shownQuestionId: string | null,
): { cardId: string; output: Record<string, unknown> } | null {
  if (!(error instanceof ApiError) || error.code !== "pending_elicitation_blocked") return null;
  const output = error.details?.typed_answer;
  const pending = error.details?.pending_elicitation;
  const id = pending && typeof pending === "object" ? (pending as { id?: unknown }).id : undefined;
  if (!output || typeof output !== "object" || Array.isArray(output)) return null;
  if (typeof id !== "string" || id !== shownQuestionId) return null;
  return { cardId: id, output: output as Record<string, unknown> };
}

export function renameConversation(id: string, title: string): Promise<Conversation> {
  return apiCall("patch", "/v1/conversations/{id}", { path: { id }, body: { title } });
}

export function setConversationModel(id: string, model: string): Promise<Conversation> {
  return apiCall("patch", "/v1/conversations/{id}", { path: { id }, body: { model } });
}

export function cancelConversation(id: string): Promise<unknown> {
  return apiCall("post", "/v1/conversations/{id}/cancel", { path: { id } });
}

export type ChoiceAnswer =
  | { kind: "one"; value: string }
  | { kind: "many"; values: string[] }
  | { kind: "dismiss" };

export function choiceAnswerBody(answer: ChoiceAnswer): CardActBody {
  if (answer.kind === "one") return { action: "answer", output: { value: answer.value } };
  if (answer.kind === "many") return { action: "answer", output: { values: answer.values } };
  return { action: "cancel" };
}

export function respondToChatChoice(
  conversationId: string,
  elicitationId: string,
  answer: ChoiceAnswer,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  return actOnCardStream(conversationId, elicitationId, choiceAnswerBody(answer), onEvent);
}

function respondToChatElicitation(
  conversationId: string,
  elicitationId: string,
  output: Readonly<Record<string, unknown>>,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  return actOnCardStream(conversationId, elicitationId, { action: "answer", output }, onEvent);
}

type ToolCallCard = { id: string; tool_call_id: string | null; state: string };

export function cardOfToolCall(cards: readonly ToolCallCard[], toolCallId: string): string | null {
  const own = cards.filter((card) => card.tool_call_id === toolCallId);
  return (own.find((card) => card.state === "open") ?? own.at(-1))?.id ?? null;
}

async function toolCallCardId(conversationId: string, toolCallId: string): Promise<string> {
  const { cards } = await apiCall("get", "/v1/conversations/{id}/cards", {
    path: { id: conversationId },
  });
  const cardId = cardOfToolCall(cards, toolCallId);
  if (cardId) return cardId;
  throw new ApiError(
    404,
    {
      code: "card_not_found",
      message: "This step has no question to answer any more.",
    },
    null,
  );
}

export async function respondToToolCallStream(
  conversationId: string,
  toolCallId: string,
  output: Readonly<Record<string, unknown>>,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  const cardId = await toolCallCardId(conversationId, toolCallId);
  return actOnCardStream(conversationId, cardId, { action: "answer", output }, onEvent);
}

export function respondToChatApproval(
  conversationId: string,
  elicitationId: string,
  confirmed: boolean,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  return actOnCardStream(
    conversationId,
    elicitationId,
    { action: "answer", output: { confirmed } },
    onEvent,
  );
}

export function respondToChatSelection(
  conversationId: string,
  elicitationId: string,
  output: { confirmed: boolean; partial?: boolean; approved_indices?: number[] },
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  return respondToChatElicitation(conversationId, elicitationId, output, onEvent);
}

export function respondToToolCall(
  conversationId: string,
  toolCallId: string,
  approved: boolean,
): Promise<ConversationRun> {
  return respondToToolCallStream(conversationId, toolCallId, { approved });
}

export async function logout(): Promise<{ endSessionUrl: string | null }> {
  const result = await apiCall("post", "/v1/identity/logout", {});
  const url = result?.end_session_url;
  return { endSessionUrl: typeof url === "string" && /^https:\/\//.test(url) ? url : null };
}

export function respondToChatForm(
  conversationId: string,
  elicitationId: string,
  output: Record<string, unknown>,
  onEvent?: (event: ConversationStreamEvent) => void,
): Promise<ConversationRun> {
  return actOnCardStream(conversationId, elicitationId, { action: "answer", output }, onEvent);
}
