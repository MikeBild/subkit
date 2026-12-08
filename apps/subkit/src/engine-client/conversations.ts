import type { components } from "@cli-core/engine-api/openapi.d.ts";
import type { EngineError } from "@cli-core/errors.ts";
import { z } from "zod";
import { type DebugCorrelationFields, debugLog } from "../debug.ts";
import type { EngineClient } from "../engine-client.ts";
import { isTransientSocketDrop } from "../repl/error-humanize.ts";
import type { ApiBody, ApiQuery } from "./http.ts";

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function synthesizeRecoveredOutcome(detail: ConversationDetail): ConversationRunOutcome & {
  __recovered: true;
} {
  const status = detail.conversation.status;
  const completedStatus =
    status === "awaiting_input"
      ? "awaiting_input"
      : status === "completed"
        ? "completed"
        : "active";
  return {
    conversation: detail.conversation,
    events: [
      {
        type: "completed",
        status: completedStatus,
        usage: null,
      },
    ],
    status,
    __recovered: true,
  };
}

export interface ExtendedTurnUsage {
  prompt_tokens_last_call: number | null;
  turn_tokens_total: number | null;
  cache_read_tokens: number | null;
  cache_read_pct: number | null;
}

export function readExtendedTurnUsage(usage: unknown): ExtendedTurnUsage {
  if (typeof usage !== "object" || usage === null) {
    return {
      prompt_tokens_last_call: null,
      turn_tokens_total: null,
      cache_read_tokens: null,
      cache_read_pct: null,
    };
  }
  const u = usage as {
    prompt_tokens_last_call?: unknown;
    turn_tokens_total?: unknown;
    cache_read_tokens?: unknown;
    cache_read_pct?: unknown;
  };
  return {
    prompt_tokens_last_call:
      typeof u.prompt_tokens_last_call === "number" ? u.prompt_tokens_last_call : null,
    turn_tokens_total: typeof u.turn_tokens_total === "number" ? u.turn_tokens_total : null,
    cache_read_tokens: typeof u.cache_read_tokens === "number" ? u.cache_read_tokens : null,
    cache_read_pct: typeof u.cache_read_pct === "number" ? u.cache_read_pct : null,
  };
}

const ForkResponseSchema = z.object({
  conversation: z
    .object({
      id: z.string().uuid(),
      tenant_id: z.string().uuid(),
      title: z.string().nullable(),
      status: z.string(),
      created_at: z.string(),
      updated_at: z.string(),
    })
    .passthrough(),
  source_conversation_id: z.string().uuid(),
  anchor_message_id: z.string().uuid(),
  copied_message_count: z.number().int().nonnegative(),
  truncated: z.boolean(),
});

type Schemas = components["schemas"];

export type ConversationSummary = Schemas["Conversation"];

export type ConversationRunOutcome = Schemas["ConversationRunOutcome"];

export type RequestCredentialFormEvent = NonNullable<
  Schemas["AppendConversationMessageBody"]["event"]
>;

export type ConversationDetail = Schemas["ConversationDetail"];

export type ResumeSummary = NonNullable<ConversationDetail["resume_summary"]>;

export type ConversationContextSnapshot = Schemas["ContextSnapshot"];

export type ToolPolicies = Schemas["ToolPoliciesResponse"];

type CreateConversationBody = ApiBody<"/v1/conversations", "post">;

type AppendConversationMessageBody = ApiBody<"/v1/conversations/{id}/messages", "post">;

type CardActBody = ApiBody<"/v1/conversations/{id}/cards/{card_id}/act", "post">;

type CardActResponse = Schemas["ActChatCardResponse"];

const CARD_ALREADY_ANSWERED = "card_already_answered";

function cardActOutput(output: unknown): Record<string, unknown> | undefined {
  if (output === null || output === undefined) return undefined;
  if (typeof output === "object" && !Array.isArray(output))
    return output as Record<string, unknown>;
  if (typeof output === "string") return { text: output };
  return { value: output };
}

export function cardActBody(output: unknown, reason: string | undefined): CardActBody {
  const answer = cardActOutput(output);
  return {
    action: "answer",
    ...(answer ? { output: answer } : {}),
    ...(reason ? { reason: reason.slice(0, 200) } : {}),
  };
}

export function cardActPath(conversationId: string, cardId: string): string {
  return `/v1/conversations/${encodeURIComponent(conversationId)}/cards/${encodeURIComponent(cardId)}/act`;
}

function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function streamOfCardReply(res: Response): Promise<Response> {
  if (!res.headers.get("content-type")?.includes("application/json")) return res;
  const reply = (await res.json().catch(() => null)) as CardActResponse | null;
  const body = reply?.outcome
    ? sseFrame("outcome", reply.outcome)
    : sseFrame("error", {
        code: CARD_ALREADY_ANSWERED,
        message: "This question was already answered.",
        ...(reply?.card ? { details: { card: reply.card } } : {}),
      });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function isAlreadyAnswered(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.name === "EngineError" &&
    (error as EngineError).code === CARD_ALREADY_ANSWERED
  );
}

export const conversationsMethods = {
  async listConversations(
    this: EngineClient,
    query: ApiQuery<"/v1/conversations", "get"> = {},
  ): Promise<Schemas["ConversationListResponse"]> {
    const { data } = await this.api.GET("/v1/conversations", { params: { query } });
    return data as Schemas["ConversationListResponse"];
  },
  createConversation(
    this: EngineClient,
    body: CreateConversationBody,
    debugContext?: DebugCorrelationFields,
  ): Promise<ConversationRunOutcome> {
    return this.request("POST", "/v1/conversations", body, undefined, debugContext);
  },
  createConversationStream(
    this: EngineClient,
    body: CreateConversationBody,
    debugContext?: DebugCorrelationFields,
  ): Promise<Response> {
    return this.streamPost("/v1/conversations", body, debugContext);
  },
  async getConversation(this: EngineClient, id: string): Promise<ConversationDetail> {
    const { data } = await this.api.GET("/v1/conversations/{id}", { params: { path: { id } } });
    return data as ConversationDetail;
  },
  appendConversationMessage(
    this: EngineClient,
    id: string,
    body: AppendConversationMessageBody,
    debugContext?: DebugCorrelationFields,
  ): Promise<ConversationRunOutcome> {
    return this.request("POST", `/v1/conversations/${id}/messages`, body, undefined, debugContext);
  },
  async submitSuggestionFeedback(
    this: EngineClient,
    conversationId: string,
    body: ApiBody<"/v1/conversations/{id}/suggest-next/feedback", "post">,
  ): Promise<void> {
    try {
      await this.api.POST("/v1/conversations/{id}/suggest-next/feedback", {
        params: { path: { id: conversationId } },
        body,
      });
    } catch (error) {
      debugLog(
        "suggest_next.feedback_failed",
        {
          conversationId,
          source: body.source,
          accepted: body.accepted,
          error: error instanceof Error ? error.message : String(error),
        },
        {},
      );
    }
  },
  appendConversationMessageStream(
    this: EngineClient,
    id: string,
    body: AppendConversationMessageBody,
    debugContext?: DebugCorrelationFields,
  ): Promise<Response> {
    return this.streamPost(`/v1/conversations/${id}/messages`, body, debugContext);
  },
  async patchConversation(
    this: EngineClient,
    id: string,
    body: ApiBody<"/v1/conversations/{id}", "patch">,
  ): Promise<ConversationSummary> {
    const { data } = await this.api.PATCH("/v1/conversations/{id}", {
      params: { path: { id } },
      body,
    });
    return data as ConversationSummary;
  },
  async previewConversationDraft(
    this: EngineClient,
    id: string,
    body: ApiBody<"/v1/conversations/{id}/preview", "post"> = {},
  ): Promise<Schemas["ConversationDirectToolResult"]> {
    const { data } = await this.api.POST("/v1/conversations/{id}/preview", {
      params: { path: { id } },
      body,
    });
    return data as Schemas["ConversationDirectToolResult"];
  },
  async probeConversationConnector(
    this: EngineClient,
    id: string,
    body: ApiBody<"/v1/conversations/{id}/probe", "post"> = {},
  ): Promise<Schemas["ConversationDirectToolResult"]> {
    const { data } = await this.api.POST("/v1/conversations/{id}/probe", {
      params: { path: { id } },
      body,
    });
    return data as Schemas["ConversationDirectToolResult"];
  },
  async patchConversationDraft(
    this: EngineClient,
    id: string,
    patches: Schemas["ConversationDraftPatchOp"][],
  ): Promise<Schemas["ConversationDirectToolResult"]> {
    const { data } = await this.api.POST("/v1/conversations/{id}/draft/patch", {
      params: { path: { id } },
      body: { patches },
    });
    return data as Schemas["ConversationDirectToolResult"];
  },
  async listConversationDraftSnapshots(
    this: EngineClient,
    id: string,
    limit?: number,
  ): Promise<Schemas["ConversationDirectToolResult"]> {
    const { data } = await this.api.GET("/v1/conversations/{id}/draft/snapshots", {
      params: { path: { id }, query: limit !== undefined ? { limit } : {} },
    });
    return data as Schemas["ConversationDirectToolResult"];
  },
  async restoreConversationDraftSnapshot(
    this: EngineClient,
    id: string,
    snapshotId?: string,
  ): Promise<Schemas["ConversationDirectToolResult"]> {
    const { data } = await this.api.POST("/v1/conversations/{id}/draft/snapshots/restore", {
      params: { path: { id } },
      body: snapshotId ? { snapshot_id: snapshotId } : {},
    });
    return data as Schemas["ConversationDirectToolResult"];
  },
  async forkConversationFromMessage(
    this: EngineClient,
    id: string,
    message_id: string,
  ): Promise<Schemas["ForkFromMessageResponse"]> {
    const { data } = await this.api.POST("/v1/conversations/{id}/fork-from-message/{message_id}", {
      params: { path: { id, message_id } },
    });
    ForkResponseSchema.parse(data);
    return data as Schemas["ForkFromMessageResponse"];
  },
  async compactConversation(
    this: EngineClient,
    id: string,
    body: ApiBody<"/v1/conversations/{id}/compact", "post"> = {},
  ): Promise<Schemas["CompactConversationResponse"]> {
    const { data } = await this.api.POST("/v1/conversations/{id}/compact", {
      params: { path: { id } },
      body,
    });
    return data as Schemas["CompactConversationResponse"];
  },
  async respondElicitationStream(
    this: EngineClient,
    conversationId: string,
    elicitationId: string,
    output: unknown,
    reason?: string,
    debugContext?: DebugCorrelationFields,
  ): Promise<Response> {
    return streamOfCardReply(
      await this.streamPost(
        cardActPath(conversationId, elicitationId),
        cardActBody(output, reason),
        debugContext,
      ),
    );
  },

  async respondElicitation(
    this: EngineClient,
    conversationId: string,
    elicitationId: string,
    output: unknown,
    reason?: string,
    debugContext?: DebugCorrelationFields,
  ): Promise<ConversationRunOutcome> {
    const path = cardActPath(conversationId, elicitationId);
    const body = cardActBody(output, reason);
    const recovered = async (strategy: string): Promise<ConversationRunOutcome> => {
      debugLog(
        "http.transport_recovery",
        { path, strategy, elicitation_id: elicitationId },
        { ...this.debugContext(debugContext), conversation_id: conversationId },
      );
      return synthesizeRecoveredOutcome(await this.getConversation(conversationId));
    };
    const act = async (): Promise<ConversationRunOutcome> => {
      const reply = await this.request<CardActResponse>(
        "POST",
        path,
        body,
        undefined,
        debugContext,
      );
      return reply.outcome ?? recovered("card_act_replay_via_detail");
    };
    try {
      return await act();
    } catch (err) {
      if (!isTransientSocketDrop(err)) throw err;
      debugLog(
        "http.transport_recovery",
        {
          path,
          strategy: "respond_elicitation_retry",
          attempt: 1,
        },
        { ...this.debugContext(debugContext), conversation_id: conversationId },
      );
      await sleepMs(2000);
      try {
        return await act();
      } catch (retryErr) {
        if (isAlreadyAnswered(retryErr)) return recovered("respond_elicitation_replay_via_detail");
        throw retryErr;
      }
    }
  },
  async cancelConversation(this: EngineClient, id: string): Promise<ConversationSummary> {
    const { data } = await this.api.POST("/v1/conversations/{id}/cancel", {
      params: { path: { id } },
    });
    return data as ConversationSummary;
  },
  async getConversationContextSnapshot(
    this: EngineClient,
    id: string,
  ): Promise<ConversationContextSnapshot> {
    const { data } = await this.api.GET("/v1/conversations/{id}/context-snapshot", {
      params: { path: { id } },
    });
    return data as ConversationContextSnapshot;
  },
  streamConversation(
    this: EngineClient,
    id: string,
    debugContext?: DebugCorrelationFields,
  ): Promise<Response> {
    return this.stream(`/v1/conversations/${id}/stream`, undefined, debugContext);
  },
  async getConversationToolPolicies(this: EngineClient, id: string): Promise<ToolPolicies> {
    const { data } = await this.api.GET("/v1/conversations/{id}/tool-policies", {
      params: { path: { id } },
    });
    return data as ToolPolicies;
  },
  async setConversationToolPolicies(
    this: EngineClient,
    id: string,
    policies: Schemas["ToolPoliciesPatchBody"]["policies"],
  ): Promise<ToolPolicies> {
    const { data } = await this.api.PUT("/v1/conversations/{id}/tool-policies", {
      params: { path: { id } },
      body: { policies },
    });
    return data as ToolPolicies;
  },
};
