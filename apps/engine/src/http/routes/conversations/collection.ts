import { createRoute, type OpenAPIHono, type RouteConfigToTypedResponse } from "@hono/zod-openapi";
import { ErrorSchema } from "../../../api/common-schemas.ts";
import { conversationCollectionOperations } from "../../../api/operations/conversation-collection.ts";
import { toHonoRoute } from "../../../api/operations/hono.ts";
import { principalOrigin } from "../../../auth/index.ts";
import {
  type ConversationTurnOutcome,
  type CreateConversationResult,
  createConversation,
  describeTurnFailure,
  humanChatAnswer,
  loadFocusExecution,
  runConversationTurn,
  serializeEvent,
  surfaceFromClientHeader,
  type TurnEvent,
  turnFailureFramePayload,
  turnSurfaceFromClientHeader,
} from "../../../conversations/public/authoring.ts";
import {
  buildMessages,
  CorrelationKeyTakenError,
  countConversations,
  getConversation,
  isConversationHiddenFor,
  listConversations,
  patchConversation,
  readConversationUsage,
  recordConversationTurnFailure,
  registerConversationAbort,
  unregisterConversationAbort,
} from "../../../conversations/public/lifecycle.ts";
import * as intake from "../../../knowledge/index.ts";
import {
  CHAT_MODEL_NOT_CONFIGURED,
  CHAT_MODEL_NOT_CONFIGURED_MESSAGE,
  chatModelAllowed,
} from "../../../llm/index.ts";
import { setupSampleActions } from "../../../onboarding/index.ts";
import { BadRequestError, HttpError, NotFoundError } from "../../errors.ts";
import { requireAuth } from "../../middleware/auth.ts";
import { ensurePermission } from "../../middleware/require-permission.ts";
import type { AppEnv } from "../../openapi.ts";
import { streamTenantSSE as streamSSE } from "../../tenant-stream.ts";
import { correlationRefusal } from "./correlation.ts";
import { conversationLocale } from "./locale.ts";
import {
  buildRuntimeContextFromRequest,
  CreateBody,
  errorFrame,
  outcomeFrame,
  RunOutcomeSchema,
  serializeConversation,
  wantsSSE,
} from "./schemas.ts";

const createRouteSpec = createRoute({
  method: "post",
  path: "/v1/conversations",
  tags: ["conversations"],
  summary: "Create a conversation",
  security: [{ bearerAuth: [] }],
  request: { body: { content: { "application/json": { schema: CreateBody } } } },
  responses: {
    201: { description: "Created", content: { "application/json": { schema: RunOutcomeSchema } } },
    400: { description: "Bad request", content: { "application/json": { schema: ErrorSchema } } },
    403: { description: "Forbidden", content: { "application/json": { schema: ErrorSchema } } },
    404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
    409: {
      description:
        "AI access requires setup or provider selection; or conversation_exists / correlation_key_conflict when the correlation_key is already held",
      content: { "application/json": { schema: ErrorSchema } },
    },
    422: {
      description:
        "conversation_model_not_configured — the model is not one of the workspace's chat models",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

export function registerCollectionRoutes(app: OpenAPIHono<AppEnv>): void {
  const operations = conversationCollectionOperations({
    buildMessages,
    countConversations,
    getConversation,
    isConversationHiddenFor,
    listConversations,
    patchConversation,
    readConversationUsage,
  });
  toHonoRoute(app, operations.list);

  app.openapi(createRouteSpec, async (c) => {
    const principal = requireAuth(c);
    const db = c.get("db");
    const body = c.req.valid("json");
    if (body.setup_sample) await ensurePermission(c, "conversation:write", undefined);
    const referencedIntakeItemIds = body.references
      ?.filter((reference) => reference.type === "intake_item")
      .map((reference) => reference.id);
    const intakeItemIds = [
      ...new Set([...(body.intake_item_ids ?? []), ...(referencedIntakeItemIds ?? [])]),
    ];
    if (intakeItemIds.length) {
      await ensurePermission(c, "intake:read", undefined);
      const visible = await Promise.all(
        intakeItemIds.map((id) => intake.getIntakeItem(principal.tenant_id, id, db)),
      );
      if (visible.some((item) => item === null)) throw new NotFoundError("intake_item");
    }
    if (body.execution_id)
      await ensurePermission(c, "execution:read", { type: "execution", id: body.execution_id });
    const focus = body.execution_id
      ? await loadFocusExecution(principal.tenant_id, body.execution_id, db, principal)
      : null;
    if (body.execution_id && !focus) throw new NotFoundError("execution");
    if (focus && body.workflow_id && focus.workflow_id !== body.workflow_id) {
      throw new BadRequestError("execution_id belongs to a different workflow than workflow_id", {
        execution_id: focus.execution_id,
        execution_workflow_id: focus.workflow_id,
        workflow_id: body.workflow_id,
      });
    }
    const correlation = {
      workflow_id: body.workflow_id ?? focus?.workflow_id ?? undefined,
      connector_id: body.connector_id,
      intake_item_ids: intakeItemIds,
    };
    const held = await correlationRefusal(db, principal, body.correlation_key, correlation);
    if (held) throw held;
    if (body.model && !(await chatModelAllowed(db, principal.tenant_id, body.model)))
      throw new HttpError(422, CHAT_MODEL_NOT_CONFIGURED, CHAT_MODEL_NOT_CONFIGURED_MESSAGE);
    const createParams = {
      tenant_id: principal.tenant_id,
      actor_id: principal.id,
      principal,
      ...(body.connector_id ? { connector_id: body.connector_id } : {}),
      ...(body.workflow_id ? { workflow_id: body.workflow_id } : {}),
      ...(focus ? { focus_execution: focus } : {}),
      ...(body.initial_message ? { initial_message: body.initial_message } : {}),
      ...(body.memory !== undefined ? { memory: body.memory } : {}),
      ...(body.model ? { model: body.model } : {}),
      ...(body.title ? { title: body.title } : {}),
      ...(body.playbook_mode ? { playbook_mode: body.playbook_mode } : {}),
      ...(body.setup_sample
        ? {
            setup_sample: {
              job: body.setup_sample,
              language: conversationLocale(c.req.header("cookie"), c.req.header("accept-language")),
            },
          }
        : {}),
      ...(body.playground ? { playground: body.playground } : {}),
      ...(intakeItemIds.length ? { intake_item_ids: intakeItemIds } : {}),
      ...(body.references && body.references.length > 0 ? { references: body.references } : {}),
      ...(body.correlation_key ? { correlation_key: body.correlation_key } : {}),
      origin_client: principalOrigin(principal),
      surface: surfaceFromClientHeader(c.req.header("x-subkit-client")),
    } as const;
    const create = () =>
      createConversation(createParams, db).catch(async (error: unknown) => {
        if (!(error instanceof CorrelationKeyTakenError)) throw error;
        throw (await correlationRefusal(db, principal, body.correlation_key, correlation)) ?? error;
      });
    const runtimeContext = buildRuntimeContextFromRequest(c, principal);
    const turnSurface = turnSurfaceFromClientHeader(c.req.header("x-subkit-client"));

    const driveTurn = async (
      created: CreateConversationResult,
      onEvent?: (ev: TurnEvent) => void,
    ): Promise<ConversationTurnOutcome> => {
      const turnAbortCtrl = await registerConversationAbort(
        principal.tenant_id,
        created.conversation.id,
        db,
      );
      try {
        return await runConversationTurn(
          {
            tenant_id: principal.tenant_id,
            conversation_id: created.conversation.id,
            actor_id: principal.id,
            principal,
            locale: conversationLocale(c.req.header("cookie"), c.req.header("accept-language")),
            user_message: created.initial_message ?? "",
            ...(created.references ? { user_references: created.references } : {}),
            answer_actor: humanChatAnswer(principal),
            user_memory: created.user_memory,
            turn_abort_ctrl: turnAbortCtrl,
            runtime_context: runtimeContext,
            ...(turnSurface ? { surface: turnSurface } : {}),
            ...(body.step_budget !== undefined ? { step_budget: body.step_budget } : {}),
            ...(onEvent ? { onEvent } : {}),
          },
          db,
        );
      } finally {
        await unregisterConversationAbort(
          principal.tenant_id,
          created.conversation.id,
          turnAbortCtrl,
        );
      }
    };

    const sampleRun = createParams.setup_sample
      ? await setupSampleActions(
          db,
          principal,
          createParams.setup_sample.job,
          c.req.raw,
          createParams.setup_sample.language,
        )
      : null;
    if (wantsSSE(c.req.header("accept"))) {
      return streamSSE(c, async (stream) => {
        let createdId: string | null = null;
        try {
          const created = await create();
          createdId = created.conversation.id;
          await stream.writeSSE({
            event: "conversation_started",
            data: JSON.stringify({ conversation: created.conversation, ...sampleRun }),
          });
          if (!created.initial_message) {
            await stream.writeSSE(
              outcomeFrame({
                conversation: created.conversation,
                result: { events: [], status: "active" },
              }),
            );
            return;
          }
          const outcome = await driveTurn(created, (ev: TurnEvent) => {
            void stream.writeSSE(serializeEvent(ev));
          });
          await stream.writeSSE(outcomeFrame(outcome));
        } catch (error) {
          const failure = describeTurnFailure(error);
          if (createdId) {
            await recordConversationTurnFailure(db, principal.tenant_id, createdId, failure).catch(
              () => {},
            );
          }
          await stream.writeSSE(errorFrame(turnFailureFramePayload(failure)));
        }
      }) as Response & RouteConfigToTypedResponse<typeof createRouteSpec>;
    }

    const created = await create();
    if (!created.initial_message) {
      return c.json(
        {
          ...serializeConversation({
            conversation: created.conversation,
            result: { events: [], status: "active" },
          }),
          ...sampleRun,
        },
        201,
      );
    }
    const outcome = await driveTurn(created);
    return c.json(serializeConversation(outcome), 201);
  });

  toHonoRoute(app, operations.detail);
  toHonoRoute(app, operations.patch);
}
