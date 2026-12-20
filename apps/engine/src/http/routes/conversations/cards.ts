import {
  createRoute,
  type OpenAPIHono,
  type RouteConfigToTypedResponse,
  z,
} from "@hono/zod-openapi";
import { ErrorSchema } from "../../../api/index.ts";
import {
  describeTurnFailure,
  serializeEvent,
  turnFailureFramePayload,
  turnSurfaceFromClientHeader,
} from "../../../conversations/public/authoring.ts";
import {
  CARD_ACTIONS,
  type CardActStart,
  type CardRef,
  type CardView,
  cardsOf,
  currentCard,
  ElicitationValidationError,
  type PreparedCardAct,
  replyToSupportRequest,
  SupportRefusedError,
  SupportRelayError,
  startCardAct,
} from "../../../conversations/public/elicitation.ts";
import {
  clearConversationTurnFailure,
  getConversation,
  recordConversationTurnFailure,
} from "../../../conversations/public/lifecycle.ts";
import { errorFields, logger } from "../../../logging/index.ts";
import { HttpError, NotFoundError } from "../../errors.ts";
import { requireAuth } from "../../middleware/auth.ts";
import type { AppEnv } from "../../openapi.ts";
import { streamTenantSSE as streamSSE } from "../../tenant-stream.ts";
import { conversationLocale } from "./locale.ts";
import {
  errorFrame,
  outcomeFrame,
  RunOutcomeSchema,
  serializeConversation,
  wantsSSE,
} from "./schemas.ts";

export const ChatCardSchema = z
  .object({
    id: z.string().uuid(),
    conversation_id: z.string().uuid(),
    kind: z.enum(["confirm", "choice", "multi", "text", "form", "support", "status", "result"]),
    state: z.enum(["open", "fulfilled", "superseded", "expired", "cancelled"]),
    question: z.string().nullable(),
    summary: z.string().nullable(),
    tool_name: z.string().nullable(),
    tool_call_id: z.string().uuid().nullable(),
    elicitation_id: z.string().uuid().nullable(),
    parent_message_id: z.string().uuid().nullable(),
    input: z.record(z.string(), z.unknown()).nullable(),
    payload: z.record(z.string(), z.unknown()),
    action: z.string().nullable(),
    answer: z.unknown(),
    reason: z.string().nullable(),
    superseded_by: z.string().uuid().nullable(),
    acting: z.boolean().describe("True while an accepted click is still being carried out."),
    expires_at: z.string().nullable(),
    resolved_at: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .openapi("ChatCard");

const CardListSchema = z.object({ cards: z.array(ChatCardSchema) }).openapi("ChatCardList");

const ActCardBody = z
  .object({
    action: z
      .enum(CARD_ACTIONS)
      .describe(
        "answer and cancel resolve a question card; send and dismiss decide a support card.",
      ),
    output: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("The answer, shaped like the originating ask_user_* output."),
    reason: z.string().max(200).optional(),
  })
  .openapi("ActChatCardBody");

const ActCardResponse = z
  .object({
    card: ChatCardSchema,
    replayed: z
      .boolean()
      .describe("True when the same action was already accepted; nothing ran a second time."),
    outcome: RunOutcomeSchema.nullable(),
  })
  .openapi("ActChatCardResponse");

const CardParam = z.object({ id: z.string().uuid(), card_id: z.string().uuid() });

const listCardsRoute = createRoute({
  method: "get",
  path: "/v1/conversations/{id}/cards",
  tags: ["conversations"],
  summary: "List the cards of a conversation with their server state",
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { description: "OK", content: { "application/json": { schema: CardListSchema } } },
    404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
  },
});

const actCardRoute = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/cards/{card_id}/act",
  tags: ["conversations"],
  summary: "Act on an open card; repeating the same action replays the result",
  security: [{ bearerAuth: [] }],
  request: {
    params: CardParam,
    body: { content: { "application/json": { schema: ActCardBody } } },
  },
  responses: {
    200: { description: "OK", content: { "application/json": { schema: ActCardResponse } } },
    404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    409: {
      description:
        "The card is no longer open (card_already_answered, card_superseded, card_expired, card_cancelled), another click on it is still running (card_busy), or a response is already running for this conversation. details.card carries the current card.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    422: {
      description:
        "The card does not offer this action (card_action_unsupported) or the answer failed validation (elicitation_validation_failed); the card stays open",
      content: { "application/json": { schema: ErrorSchema } },
    },
    502: {
      description:
        "The support request could not reach the central support through the installed subkit-support workflows (support_relay_failed, support_relay_refused); the card stays open",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

function cardRefused(prepared: Exclude<PreparedCardAct, { kind: "claimed" | "replay" }>): never {
  switch (prepared.kind) {
    case "not_found":
      throw new NotFoundError("card");
    case "closed":
      throw new HttpError(409, prepared.code, `The card is ${prepared.card.state}.`, {
        details: { card: prepared.card },
      });
    case "busy":
      throw new HttpError(409, "card_busy", "Another click on this card is still running.", {
        details: { card: prepared.card },
      });
    case "unsupported":
      throw new HttpError(
        422,
        "card_action_unsupported",
        `This ${prepared.card.kind} card does not offer that action.`,
        { details: { card: prepared.card } },
      );
  }
}

function withoutTurn(prepared: PreparedCardAct): CardView {
  if (prepared.kind === "replay") return prepared.card;
  if (prepared.kind === "claimed") throw new Error("card_claim_unexpected");
  return cardRefused(prepared);
}

const SupportReplyBody = z
  .object({
    status: z
      .enum(["in_progress", "answered"])
      .describe("Moves the request forward; a status never moves back."),
    message: z
      .string()
      .trim()
      .min(1)
      .max(5000)
      .optional()
      .describe("The reply, delivered as a message in the conversation the request came from."),
  })
  .openapi("SupportReplyBody");

const SupportReplyResponse = z
  .object({
    card: ChatCardSchema,
    message_id: z.string().uuid().nullable(),
  })
  .openapi("SupportReplyResponse");

const supportReplyRoute = createRoute({
  method: "post",
  path: "/v1/support/requests/{intake_item_id}/replies",
  tags: ["feedback"],
  summary: "Answer a support request sent from a chat and move its status forward",
  security: [{ bearerAuth: [] }],
  request: {
    params: z.object({ intake_item_id: z.string().uuid() }),
    body: { content: { "application/json": { schema: SupportReplyBody } } },
  },
  responses: {
    200: { description: "OK", content: { "application/json": { schema: SupportReplyResponse } } },
    404: {
      description: "No support request from a chat has this intake item",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

function logCardTurnFailureWrite(conversation_id: string, write: "clear" | "record") {
  return (error: unknown) =>
    logger.warn({
      module: "conversation",
      action: "card_act.turn_failure_write_failed",
      msg: "writing the turn failure of a card act failed",
      conversation_id,
      write,
      ...errorFields(error),
    });
}

export function registerCardRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(supportReplyRoute, async (c) => {
    const principal = requireAuth(c);
    const db = c.get("db");
    const { intake_item_id } = c.req.valid("param");
    const body = c.req.valid("json");
    let replied: Awaited<ReturnType<typeof replyToSupportRequest>>;
    try {
      replied = await replyToSupportRequest(db, {
        tenant_id: principal.tenant_id,
        intake_item_id,
        status: body.status,
        principal,
        ...(body.message ? { message: body.message } : {}),
      });
    } catch (error) {
      if (error instanceof SupportRefusedError) throw new NotFoundError("support_request");
      throw error;
    }
    const card = await currentCard(db, {
      tenant_id: principal.tenant_id,
      conversation_id: replied.conversation_id,
      card_id: replied.card_id,
    });
    if (!card) throw new NotFoundError("support_request");
    return c.json({ card, message_id: replied.message_id }, 200);
  });

  app.openapi(listCardsRoute, async (c) => {
    const principal = requireAuth(c);
    const db = c.get("db");
    const { id } = c.req.valid("param");
    const detail = await getConversation(principal.tenant_id, id, db, principal);
    if (!detail) throw new NotFoundError("conversation");
    const cards = await cardsOf(db, { tenant_id: principal.tenant_id, conversation_id: id });
    return c.json({ cards }, 200);
  });

  app.openapi(actCardRoute, async (c) => {
    const principal = requireAuth(c);
    const db = c.get("db");
    const { id, card_id } = c.req.valid("param");
    const body = c.req.valid("json");
    const ref: CardRef = { tenant_id: principal.tenant_id, conversation_id: id, card_id };
    const request = {
      action: body.action,
      ...(body.output ? { output: body.output } : {}),
      ...(body.reason ? { reason: body.reason } : {}),
    };
    let start: CardActStart;
    try {
      start = await startCardAct(db, {
        ref,
        principal,
        request,
        surface: "http",
        turn_surface: turnSurfaceFromClientHeader(c.req.header("x-subkit-client")),
        locale: conversationLocale(c.req.header("cookie"), c.req.header("accept-language")),
      });
    } catch (error) {
      if (error instanceof SupportRefusedError)
        throw new HttpError(422, error.code, "This card carries no support request.");
      if (error instanceof SupportRelayError)
        throw new HttpError(
          502,
          error.code,
          `The support request was not sent: ${error.message} Try again.`,
        );
      throw error;
    }
    if (start.kind === "settled")
      return c.json({ card: withoutTurn(start.prepared), replayed: true, outcome: null }, 200);
    const refuse = (error: unknown): never => {
      if (error instanceof ElicitationValidationError)
        throw new HttpError(422, "elicitation_validation_failed", error.message, {
          details: {
            elicitation_id: error.elicitation_id,
            field_errors: error.field_errors,
            pending_elicitation: error.pending_elicitation,
          },
        });
      throw error;
    };

    if (wantsSSE(c.req.header("accept"))) {
      return streamSSE(c, async (stream) => {
        try {
          await clearConversationTurnFailure(db, principal.tenant_id, id).catch(
            logCardTurnFailureWrite(id, "clear"),
          );
          const run = await start.run((ev) => void stream.writeSSE(serializeEvent(ev)));
          const card = run.kind === "acted" ? run.card : withoutTurn(run.prepared);
          await stream.writeSSE(
            serializeEvent({ type: "data_part", data_type: "card", payload: card }),
          );
          if (run.kind === "acted") await stream.writeSSE(outcomeFrame(run.outcome));
        } catch (error) {
          try {
            refuse(error);
          } catch (refusal) {
            if (refusal instanceof HttpError) {
              await stream.writeSSE(
                errorFrame({
                  code: refusal.code,
                  message: refusal.message,
                  ...(refusal.details ? { details: refusal.details } : {}),
                }),
              );
              return;
            }
            const failure = describeTurnFailure(refusal);
            await recordConversationTurnFailure(db, principal.tenant_id, id, failure).catch(
              logCardTurnFailureWrite(id, "record"),
            );
            await stream.writeSSE(errorFrame(turnFailureFramePayload(failure)));
          }
        }
      }) as Response & RouteConfigToTypedResponse<typeof actCardRoute>;
    }

    try {
      const run = await start.run();
      if (run.kind === "settled")
        return c.json({ card: withoutTurn(run.prepared), replayed: true, outcome: null }, 200);
      return c.json(
        { card: run.card, replayed: false, outcome: serializeConversation(run.outcome) },
        200,
      );
    } catch (error) {
      return refuse(error);
    }
  });
}
