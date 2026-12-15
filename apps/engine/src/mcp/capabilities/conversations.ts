import { randomUUID } from "node:crypto";
import type { Tool } from "@modelcontextprotocol/client";
import { z } from "zod";
import { actorOf, actorType } from "../../audit/actor.ts";
import { principalOrigin } from "../../auth/origin.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { appendUserMessage, createConversation } from "../../conversations/public/authoring.ts";
import {
  type ElicitationRecord,
  type FormBridgeToolName,
  getElicitation,
  listElicitationsForConversation,
  mapElicitResultToAskUserOutput,
  stageElicitationAnswer,
} from "../../conversations/public/elicitation.ts";
import {
  assertConversationWriter,
  conversationTurnInFlight,
  conversationTurnStartedAfter,
  getConversation,
  isConversationReadable,
  patchConversation,
  withReservedConversationTurn,
} from "../../conversations/public/lifecycle.ts";
import {
  approvalHandleFromElicitationInput,
  CorrelationKeyTakenError,
  elicitationInputForClient,
  resolvePublicBaseUrl,
  suggestConversationsByTopic,
} from "../../conversations/public/tool-contract.ts";
import type { Db } from "../../db/client.ts";
import * as intake from "../../knowledge/index.ts";
import {
  CHAT_MODEL_NOT_CONFIGURED,
  CHAT_MODEL_NOT_CONFIGURED_MESSAGE,
  chatModelAllowed,
  chatModelName,
} from "../../llm/index.ts";
import { logger } from "../../logging/index.ts";
import { enqueueConversationRunTurn } from "../../queue/handlers/conversation-run-turn.ts";
import { getBoss } from "../../queue/index.ts";
import { can } from "../../rbac/evaluator.ts";
import { MCP_ELICITATION_BLURB } from "../../tools/policy.ts";
import { mcpErrorCodeOf, toMcpErrorText } from "../error-adapter.ts";
import { zodToJsonSchema7 } from "../json-schema.ts";
import {
  insertMcpTask,
  rearmMcpTaskForNativeElicitation,
  setMcpTaskFailure,
  setMcpTaskJobId,
} from "../tasks/store.ts";
import {
  CONVERSATION_TASK_POLL_INTERVAL_MS,
  CONVERSATION_TASK_TTL_MS,
} from "../tasks/task-store.ts";
import { readConversationCommit } from "./conversation-commit.ts";
import { normalizeCorrelationKey } from "./conversation-correlation.ts";
import {
  deliverPendingNativeElicitationCore,
  type NativeElicitationTransport,
} from "./conversation-native-elicitation.ts";
import { StartArgs } from "./conversation-start-args.ts";
import { correlatedStart } from "./conversation-start-correlated.ts";
import { finalRunLinkReply } from "./final-run-link-reply.ts";
import { buildToolAnnotations } from "./tool-meta.ts";
import { projectTurnEnvelopeForClient } from "./turn-projection.ts";

const CONVERSATION_TOOL_PREFIX = "conversation_";

const conversationToolNames = new Set<string>();

export function isConversationToolName(name: string): boolean {
  if (name.startsWith(CONVERSATION_TOOL_PREFIX)) return true;
  if (!conversationToolNames.has(name)) listConversationTools();
  return conversationToolNames.has(name);
}

const AppendArgs = z.object({
  conversation_id: z.string(),
  message: z.string(),
  model: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional: switch this conversation to another chat model from access.chat_models before the turn runs.",
    ),
});
const RespondElicitationArgs = z.object({
  conversation_id: z.string(),
  elicitation_id: z.string(),
  output: z.unknown(),
  reason: z.string().optional(),
});
const GetArgs = z.object({
  conversation_id: z.string(),
});
const CommitArgs = z.object({
  conversation_id: z.string(),
});
const SuggestRelatedArgs = z.object({
  message: z.string().min(1),
  workflow_id: z
    .string()
    .uuid()
    .optional()
    .describe("The workflow the work is about: its open conversations come first."),
});

async function refusedChatModel(
  db: Db,
  tenant_id: string,
  model: string | undefined,
): Promise<HandleConversationToolResult | null> {
  if (model === undefined || (await chatModelAllowed(db, tenant_id, model))) return null;
  return errorText(`${CHAT_MODEL_NOT_CONFIGURED}: ${CHAT_MODEL_NOT_CONFIGURED_MESSAGE}`);
}

function conversationModel(model: string | null | undefined) {
  return model ? { model: { id: model, name: chatModelName(model) } } : {};
}

function jsonSchema(schema: z.ZodTypeAny): Tool["inputSchema"] {
  return zodToJsonSchema7(schema) as Tool["inputSchema"];
}

export function listConversationTools(): Tool[] {
  const tools: Tool[] = [
    {
      name: "conversation_start",
      title: "Start conversation",
      description: `Create or edit a workflow or connector, or set up the domain knowledge and conventions that ground authoring (knowledge sources and skills) — this is the ONLY way to author on this surface, and the entry point for OAuth authorization. There is no separate build, draft, or dry-run tool to call: the engine performs every authoring step inside this conversation and surfaces the results to you here. Pass intake_item_ids to begin a persisted, selected clip review; inspect and prepare the clips in the conversation, then use its authenticated Cockpit conversation link for a person's final knowledge confirmation. Opens a new authoring conversation and runs the first turn in the background — returns immediately with a task to poll via conversation_get. One conversation per piece of work, so its context, draft and decisions carry over: pass a correlation_key that identifies the work (for example your thread id plus its subject). A later start with the same key continues that conversation: the message runs as its next turn and the reply says resumed: true. If it waits for an answer, the reply points to the open question instead; if it is still answering, the reply says so and nothing is added. A key that belongs to a conversation about another workflow or connector is refused with correlation_key_conflict. Without a key every start opens a new conversation; with workflow_id, the reply lists your other open conversations about that workflow under related_open_conversations. To continue a conversation whose id you know, use conversation_append. ${MCP_ELICITATION_BLURB}.`,
      inputSchema: jsonSchema(StartArgs),
      annotations: buildToolAnnotations("tenant_write", "conversation_start"),
      execution: { taskSupport: "optional" },
    },
    {
      name: "conversation_append",
      title: "Append to conversation",
      description: `Continue an authoring conversation — append a user message and run another turn in the background. Returns immediately with a task to poll; use this to answer the engine's questions or steer connector/workflow authoring. ${MCP_ELICITATION_BLURB}.`,
      inputSchema: jsonSchema(AppendArgs),
      annotations: buildToolAnnotations("tenant_write", "conversation_append"),
      execution: { taskSupport: "optional" },
    },
    {
      name: "conversation_respond_elicitation",
      title: "Respond to elicitation",
      description:
        "Resolve a pending ask_user_* elicitation with the user's answer and resume the loop in the background. Returns immediately with a task to poll.",
      inputSchema: jsonSchema(RespondElicitationArgs),
      annotations: buildToolAnnotations("tenant_write", "conversation_respond_elicitation"),
      execution: { taskSupport: "optional" },
    },
    {
      name: "conversation_get",
      title: "Get conversation",
      description:
        "Poll the state of a backgrounded conversation turn. Returns status (working | completed | failed | input_required), the turn events when finished, the pending elicitation form when input is required, and the committed workflow id when committed. While status is working it also carries a heartbeat — phase, elapsed_ms, and last_action (the newest authoring step) — so you can tell an in-progress turn from a hung one; keep polling until status is no longer working. Status is working only while a turn is queued, running or parked; when no turn runs (for example after a question expired unanswered) it is completed with an idle_reason.",
      inputSchema: jsonSchema(GetArgs),
      annotations: buildToolAnnotations("tenant_read", "conversation_get"),
      execution: { taskSupport: "forbidden" },
    },
    {
      name: "conversation_commit",
      title: "Get committed workflow",
      description:
        "Report the persisted commit state of a conversation's workflow — the version written, its id, and the steps present, read from the persisted rows. Read-only: it never persists anything; a draft with unpersisted edits returns a NOT COMMITTED error instead of success.",
      inputSchema: jsonSchema(CommitArgs),
      annotations: buildToolAnnotations("tenant_read", "conversation_commit"),
      execution: { taskSupport: "forbidden" },
    },
    {
      name: "suggest_related_conversations",
      title: "Suggest related conversations",
      description:
        "Before starting a NEW conversation, check whether this prompt continues a prior one. Returns your open conversations (active or waiting for an answer, the caller's own only): with workflow_id, the ones about that workflow first (match same_workflow), then those whose topic is semantically related (match topic). Resume one with conversation_append(conversation_id) instead of losing the earlier context, or start fresh if none is returned. Suggestion only: it never resumes anything itself.",
      inputSchema: jsonSchema(SuggestRelatedArgs),
      annotations: buildToolAnnotations("tenant_read", "suggest_related_conversations"),
      execution: { taskSupport: "forbidden" },
    },
  ];
  for (const tool of tools) conversationToolNames.add(tool.name);
  return tools;
}

interface HandleConversationToolParams {
  db: Db;
  principal: ResolvedPrincipal;
  name: string;
  args: Record<string, unknown>;
  playground?: boolean;
  taskAugmented?: boolean;
  nativeElicitation?: NativeElicitationTransport;
}

export interface HandleConversationToolResult {
  isError: boolean;
  content: Array<{ type: "text" } & { text: string }>;
  createTaskResult?: {
    content: Array<{ type: "text"; text: string }>;
    task: {
      taskId: string;
      status: "working";
      ttl: number;
      createdAt: string;
      lastUpdatedAt: string;
      pollInterval: number;
    };
  };
}

function cockpitConversationHandoff(conversationId: string): {
  conversation_url?: string;
  conversation_path: string;
  conversation_next_action: string;
} {
  const conversation_path = `/cockpit/chat/${encodeURIComponent(conversationId)}`;
  const base = resolvePublicBaseUrl();
  if (base) {
    return {
      conversation_url: `${base}${conversation_path}`,
      conversation_path,
      conversation_next_action:
        "Open the authenticated Cockpit conversation to continue review and preparation. A person must confirm any intake proposal before it becomes knowledge or a skill.",
    };
  }
  return {
    conversation_path,
    conversation_next_action:
      "Open this path in the authenticated Cockpit to continue review and preparation. A person must confirm any intake proposal before it becomes knowledge or a skill.",
  };
}

type BackgroundTurnParams = {
  turn_id?: string;
  db: Db;
  principal: ResolvedPrincipal;
  conversation_id: string;
  kind: "start" | "append" | "respond_elicitation";
  user_message_id: string | null;
  elicitation_id?: string;
  reason?: string;
  taskAugmented?: boolean;
  answer_channel?: "model_relay" | "mcp_native";
  reuse_task_id?: string;
  resumed?: boolean;
  extra?: Record<string, unknown>;
  conversation_url?: string;
  conversation_path?: string;
  conversation_next_action?: string;
};

async function backgroundTurn(p: BackgroundTurnParams): Promise<HandleConversationToolResult> {
  return p.turn_id
    ? backgroundTurnReserved({ ...p, turn_id: p.turn_id })
    : withReservedConversationTurn(p.db, p.principal.tenant_id, p.conversation_id, (turn_id) =>
        backgroundTurnReserved({ ...p, turn_id }),
      );
}

async function backgroundTurnReserved(
  p: BackgroundTurnParams & { turn_id: string },
): Promise<HandleConversationToolResult> {
  const taskId = p.reuse_task_id
    ? p.reuse_task_id
    : await insertMcpTask(
        {
          tenant_id: p.principal.tenant_id,
          conversation_id: p.conversation_id,
          kind: p.kind,
          actor: actorOf(p.principal),
          request_source: "mcp",
          user_message_id: p.user_message_id,
        },
        p.db,
      );
  if (p.reuse_task_id) {
    const rearmed = await rearmMcpTaskForNativeElicitation(
      {
        tenant_id: p.principal.tenant_id,
        task_id: taskId,
        actor: actorOf(p.principal),
      },
      p.db,
    );
    if (!rearmed) return errorText("task not found while resuming native elicitation");
  }

  let jobId: string | null;
  const attemptId = randomUUID();
  try {
    await setMcpTaskJobId(p.principal.tenant_id, taskId, attemptId, p.db);
    jobId = await enqueueConversationRunTurn(
      getBoss(),
      p.db,
      {
        tenant_id: p.principal.tenant_id,
        conversation_id: p.conversation_id,
        mcp_task_id: taskId,
        turn_id: p.turn_id,
        actor_id: p.principal.id,
        principal: p.principal,
        kind: p.kind,
        ...(p.elicitation_id ? { elicitation_id: p.elicitation_id } : {}),
        ...(p.answer_channel ? { answer_channel: p.answer_channel } : {}),
        ...(p.reason ? { reason: p.reason } : {}),
      },
      { id: attemptId },
    );
  } catch (err) {
    await setMcpTaskFailure(p.principal.tenant_id, taskId, "enqueue_failed", p.db);
    return errorText(
      `failed to enqueue conversation turn: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!jobId) {
    await setMcpTaskFailure(p.principal.tenant_id, taskId, "enqueue_failed", p.db);
    return errorText("failed to enqueue conversation turn: queue rejected the job");
  }
  if (jobId !== attemptId) {
    await setMcpTaskFailure(p.principal.tenant_id, taskId, "enqueue_id_mismatch", p.db);
    return errorText("failed to enqueue conversation turn: queue returned an unexpected job id");
  }

  const now = new Date().toISOString();
  if (p.taskAugmented) {
    return {
      isError: false,
      content: [],
      createTaskResult: {
        content: [],
        task: {
          taskId,
          status: "working",
          ttl: CONVERSATION_TASK_TTL_MS,
          createdAt: now,
          lastUpdatedAt: now,
          pollInterval: CONVERSATION_TASK_POLL_INTERVAL_MS,
        },
      },
    };
  }
  return successText({
    conversation_id: p.conversation_id,
    mcp_task_id: taskId,
    turn_id: p.turn_id,
    ...(p.resumed ? { resumed: true } : {}),
    ...p.extra,
    ...(p.conversation_url ? { conversation_url: p.conversation_url } : {}),
    ...(p.conversation_path ? { conversation_path: p.conversation_path } : {}),
    ...(p.conversation_next_action ? { conversation_next_action: p.conversation_next_action } : {}),
    status: "working",
    poll_with: "conversation_get",
    poll_arg: { conversation_id: p.conversation_id },
  });
}

export async function deliverPendingNativeElicitation(p: {
  db: Db;
  principal: ResolvedPrincipal;
  pending: ElicitationRecord;
  nativeElicitation: NativeElicitationTransport;
  reuse_task_id?: string;
}): Promise<HandleConversationToolResult | null> {
  return deliverPendingNativeElicitationCore({
    ...p,
    resume: async (resume) =>
      await backgroundTurn({
        db: p.db,
        principal: p.principal,
        conversation_id: p.pending.conversation_id,
        kind: "respond_elicitation",
        user_message_id: null,
        elicitation_id: p.pending.id,
        ...(resume.turn_id ? { turn_id: resume.turn_id } : {}),
        answer_channel: "mcp_native",
        ...(resume.reuse_task_id ? { reuse_task_id: resume.reuse_task_id } : {}),
        ...(resume.reason ? { reason: resume.reason } : {}),
      }),
  });
}

export async function resumeConversationTaskFromMcpInput(p: {
  db: Db;
  principal: ResolvedPrincipal;
  task_id: string;
  conversation_id: string;
  inputResponses: Record<string, unknown>;
}): Promise<void> {
  const elicitation = (
    await listElicitationsForConversation(p.principal.tenant_id, p.conversation_id, p.db)
  ).find((row) => row.status === "pending" && Object.hasOwn(p.inputResponses, row.id));
  if (!elicitation) return;
  if (approvalHandleFromElicitationInput(elicitation.input)) return;

  const response = p.inputResponses[elicitation.id];
  if (!response || typeof response !== "object" || Array.isArray(response)) return;
  const result = response as { action?: unknown; content?: unknown };
  const action = result.action;
  if (action !== "accept" && action !== "decline" && action !== "cancel") return;

  const output =
    action === "accept" &&
    result.content &&
    typeof result.content === "object" &&
    !Array.isArray(result.content)
      ? mapElicitResultToAskUserOutput(
          elicitation.tool_name as FormBridgeToolName,
          elicitation.input,
          result.content as Record<string, unknown>,
        )
      : null;

  await assertConversationWriter(p.db, {
    tenant_id: p.principal.tenant_id,
    conversation_id: p.conversation_id,
    actor_id: p.principal.id,
    principal: p.principal,
  });
  await withReservedConversationTurn(
    p.db,
    p.principal.tenant_id,
    p.conversation_id,
    async (turn_id) => {
      const staged = await stageElicitationAnswer(
        {
          tenant_id: p.principal.tenant_id,
          conversation_id: p.conversation_id,
          id: elicitation.id,
          output,
        },
        p.db,
      );
      if (staged.kind !== "staged") return { isError: true };
      await backgroundTurn({
        db: p.db,
        principal: p.principal,
        conversation_id: p.conversation_id,
        turn_id,
        kind: "respond_elicitation",
        user_message_id: null,
        elicitation_id: elicitation.id,
        answer_channel: "mcp_native",
        reuse_task_id: p.task_id,
      });
      return { isError: false };
    },
  );
}

async function refuseApprovalElicitation(
  db: Db,
  principal: ResolvedPrincipal,
  args: { conversation_id: string; elicitation_id: string },
): Promise<HandleConversationToolResult | null> {
  const row = await getElicitation(principal.tenant_id, args.elicitation_id, db);
  if (!row || row.conversation_id !== args.conversation_id) return null;
  const approvalId = approvalHandleFromElicitationInput(row.input);
  if (!approvalId) return null;

  logger.warn({
    module: "mcp",
    action: "mcp.conversation.approval_elicitation_refused",
    msg: "conversation_respond_elicitation named an elicitation that carries an approval handle; a model cannot grant a human's approval",
    tool: "conversation_respond_elicitation",
    conversation_id: args.conversation_id,
    elicitation_id: args.elicitation_id,
    approval_id: approvalId,
    elicitation_tool: row.tool_name,
    principal_id: principal.id,
    tenant_id: principal.tenant_id,
  });
  const approvalUrl =
    row.input && typeof row.input === "object" && !Array.isArray(row.input)
      ? (row.input as { approval_url?: unknown }).approval_url
      : undefined;
  const hasUrl = typeof approvalUrl === "string" && approvalUrl.length > 0;
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({
          status: "cannot_help",
          error_code: "approval_requires_human",
          elicitation_id: args.elicitation_id,
          approval_id: approvalId,
          ...(hasUrl ? { approval_url: approvalUrl } : {}),
          message:
            `Elicitation ${args.elicitation_id} is a person's approval decision for approval ${approvalId}, not a question you may answer. ` +
            "Resolving it would perform a write the engine is holding, so this tool refuses it — nothing was written and nothing was resolved. " +
            (hasUrl
              ? "Give the user the approval_url below and let them decide in their browser after signing in; the link selects the pending request but is not an identity or an approval by itself. " +
                "Once they decide, the engine resolves this pause and carries out the held call on its own — you do not need to do anything else, and you must not relay their answer back through this tool. "
              : "The user grants or declines it themselves on the surface where it was raised. "),
          approval_window:
            "Approvals expire 24 hours after they are raised. If nobody decides in time the engine cancels the pause, reactivates the conversation, and the held call never runs.",
          next_best_actions: ["conversation_get"],
        }),
      },
    ],
  };
}

export async function handleConversationTool(
  p: HandleConversationToolParams,
): Promise<HandleConversationToolResult> {
  const { db, principal, name, args, playground, taskAugmented, nativeElicitation } = p;
  try {
    if (name === "conversation_start") {
      const parsed = StartArgs.safeParse(args);
      if (!parsed.success) return errorText("message is required");
      const keyed = normalizeCorrelationKey(parsed.data.correlation_key);
      if (!keyed.ok) return errorText(keyed.message);
      const key = keyed.key;
      const correlation = correlatedStart({
        db,
        principal,
        key,
        requested: {
          workflow_id: parsed.data.workflow_id,
          connector_id: parsed.data.connector_id,
          intake_item_ids: parsed.data.intake_item_ids,
        },
        append: (conversation_id) =>
          handleConversationTool({
            ...p,
            name: "conversation_append",
            args: {
              conversation_id,
              message: parsed.data.message,
              ...(parsed.data.model ? { model: parsed.data.model } : {}),
            },
          }),
      });
      const resumed = await correlation.resumeIfKnown();
      if (resumed) return resumed;
      const refused = await refusedChatModel(db, principal.tenant_id, parsed.data.model);
      if (refused) return refused;
      if (parsed.data.intake_item_ids?.length) {
        const decision = await can(db, {
          tenant_id: principal.tenant_id,
          principal,
          permission: "intake:read",
        });
        if (!decision.allow) return errorText("not authorized to review collected clips");
        const selected = await Promise.all(
          parsed.data.intake_item_ids.map((id) =>
            intake.getIntakeItem(principal.tenant_id, id, db),
          ),
        );
        if (selected.some((item) => item === null))
          return errorText("selected intake item not found");
      }
      let created: Awaited<ReturnType<typeof createConversation>>;
      try {
        created = await createConversation(
          {
            tenant_id: principal.tenant_id,
            actor_id: principal.id,
            principal,
            ...(key ? { correlation_key: key, reserve_first_turn: true } : {}),
            ...(parsed.data.connector_id ? { connector_id: parsed.data.connector_id } : {}),
            ...(parsed.data.workflow_id ? { workflow_id: parsed.data.workflow_id } : {}),
            ...(parsed.data.intake_item_ids?.length
              ? { intake_item_ids: parsed.data.intake_item_ids }
              : {}),
            initial_message: parsed.data.message,
            ...(parsed.data.model ? { model: parsed.data.model } : {}),
            ...(playground ? { playground } : {}),
            origin_client: principalOrigin(principal),
            surface: "mcp",
          },
          db,
        );
      } catch (error) {
        const winner =
          error instanceof CorrelationKeyTakenError ? await correlation.resumeIfKnown() : null;
        if (winner) return winner;
        throw error;
      }
      const related = await correlation.related(created.conversation.id);
      const turn = (turn_id?: string) =>
        backgroundTurn({
          db,
          principal,
          conversation_id: created.conversation.id,
          kind: "start",
          user_message_id: created.initial_message_id,
          ...(turn_id ? { turn_id } : {}),
          ...(taskAugmented ? { taskAugmented } : {}),
          ...cockpitConversationHandoff(created.conversation.id),
          extra: {
            ...(key ? { correlation_key: key } : {}),
            ...(related ? { related_open_conversations: related } : {}),
          },
        });
      return created.first_turn_id
        ? withReservedConversationTurn(
            db,
            principal.tenant_id,
            created.conversation.id,
            turn,
            created.first_turn_id,
          )
        : turn();
    }

    if (name === "conversation_append") {
      const parsed = AppendArgs.safeParse(args);
      if (!parsed.success) return errorText("conversation_id and message are required");
      await assertConversationWriter(db, {
        tenant_id: principal.tenant_id,
        conversation_id: parsed.data.conversation_id,
        actor_id: principal.id,
        principal,
      });
      const refused = await refusedChatModel(db, principal.tenant_id, parsed.data.model);
      if (refused) return refused;
      return await withReservedConversationTurn(
        db,
        principal.tenant_id,
        parsed.data.conversation_id,
        async (turn_id) => {
          if (parsed.data.model)
            await patchConversation(
              {
                tenant_id: principal.tenant_id,
                conversation_id: parsed.data.conversation_id,
                actor_id: principal.id,
                actor_type: actorType(principal),
                principal,
                model: parsed.data.model,
              },
              db,
            );
          const appended = await appendUserMessage(
            {
              tenant_id: principal.tenant_id,
              conversation_id: parsed.data.conversation_id,
              actor_id: principal.id,
              principal,
              message: parsed.data.message,
              turn_id,
            },
            db,
          );
          return backgroundTurn({
            db,
            turn_id,
            principal,
            conversation_id: parsed.data.conversation_id,
            kind: "append",
            user_message_id: appended.message_id,
            ...(taskAugmented ? { taskAugmented } : {}),
          });
        },
      );
    }

    if (name === "conversation_respond_elicitation") {
      const parsed = RespondElicitationArgs.safeParse(args);
      if (!parsed.success) {
        return errorText("conversation_id and elicitation_id are required");
      }
      await assertConversationWriter(db, {
        tenant_id: principal.tenant_id,
        conversation_id: parsed.data.conversation_id,
        actor_id: principal.id,
        principal,
      });
      const refusal = await refuseApprovalElicitation(db, principal, parsed.data);
      if (refusal) return refusal;
      const linked = await finalRunLinkReply(db, principal, {
        tool: name,
        conversation_id: parsed.data.conversation_id,
        elicitation_id: parsed.data.elicitation_id,
        output: parsed.data.output,
      });
      if (linked) return linked;
      return await withReservedConversationTurn(
        db,
        principal.tenant_id,
        parsed.data.conversation_id,
        async (turn_id) => {
          const staged = await stageElicitationAnswer(
            {
              tenant_id: principal.tenant_id,
              conversation_id: parsed.data.conversation_id,
              id: parsed.data.elicitation_id,
              output: parsed.data.output,
            },
            db,
          );
          if (staged.kind === "not_found") return errorText("elicitation not found");
          if (staged.kind === "already_resolved") {
            return errorText(`elicitation already ${staged.existing.status}`);
          }
          return backgroundTurn({
            db,
            turn_id,
            principal,
            conversation_id: parsed.data.conversation_id,
            kind: "respond_elicitation",
            user_message_id: null,
            elicitation_id: parsed.data.elicitation_id,
            ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
            ...(taskAugmented ? { taskAugmented } : {}),
          });
        },
      );
    }

    if (name === "conversation_get") {
      const parsed = GetArgs.safeParse(args);
      if (!parsed.success) return errorText("conversation_id is required");
      return conversationGet(db, principal, parsed.data.conversation_id, {
        ...(nativeElicitation ? { nativeElicitation } : {}),
      });
    }

    if (name === "suggest_related_conversations") {
      const parsed = SuggestRelatedArgs.safeParse(args);
      if (!parsed.success) return errorText("message is required");
      const suggestions = await suggestConversationsByTopic(
        {
          tenant_id: principal.tenant_id,
          owner_id: principal.id,
          message: parsed.data.message,
          ...(parsed.data.workflow_id ? { workflow_id: parsed.data.workflow_id } : {}),
        },
        db,
      );
      return successText({ suggestions });
    }

    if (name === "conversation_commit") {
      const parsed = CommitArgs.safeParse(args);
      if (!parsed.success) return errorText("conversation_id is required");
      const linked =
        (await isConversationReadable(db, {
          tenant_id: principal.tenant_id,
          conversation_id: parsed.data.conversation_id,
          principal,
        })) &&
        (await finalRunLinkReply(db, principal, {
          tool: name,
          conversation_id: parsed.data.conversation_id,
        }));
      if (linked) return linked;
      return readConversationCommit(db, principal, parsed.data.conversation_id);
    }

    return errorText(`unknown conversation tool: ${name}`);
  } catch (err) {
    const conversationId =
      typeof args.conversation_id === "string" ? args.conversation_id : undefined;
    logger.warn({
      module: "mcp",
      action: "mcp.conversation_tool.failed",
      msg: "conversation tool call failed",
      tool: name,
      ...(conversationId ? { conversation_id: conversationId } : {}),
      tenant_id: principal.tenant_id,
      principal_id: principal.id,
      error_name: err instanceof Error ? err.name : typeof err,
      error_code: mcpErrorCodeOf(err),
      error: err instanceof Error ? err.message : String(err),
    });
    return errorText(toMcpErrorText(err));
  }
}

async function conversationGet(
  db: Db,
  principal: ResolvedPrincipal,
  conversation_id: string,
  opts: {
    nativeElicitation?: NonNullable<HandleConversationToolParams["nativeElicitation"]>;
  } = {},
): Promise<HandleConversationToolResult> {
  if (
    !(await isConversationReadable(db, {
      tenant_id: principal.tenant_id,
      conversation_id,
      principal,
    }))
  )
    return errorText("conversation not found");
  const detail = await getConversation(principal.tenant_id, conversation_id, db);
  if (!detail) return errorText("conversation not found");
  const chosen = conversationModel(detail.conversation.model);

  const { latestMcpTaskForConversation } = await import("../tasks/store.ts");
  const latest = await latestMcpTaskForConversation(principal.tenant_id, conversation_id, db);

  if (!latest) {
    if (detail.conversation.status === "awaiting_input") {
      return successText({ status: "input_required", conversation_id, ...chosen });
    }
    if (!(await conversationTurnInFlight(db, principal.tenant_id, conversation_id)))
      return idleConversation(db, principal.tenant_id, conversation_id, chosen);
    return workingHeartbeat(
      db,
      principal.tenant_id,
      conversation_id,
      Date.parse(detail.conversation.updated_at),
      chosen,
    );
  }

  if (latest.failure_reason) {
    return successText({
      status: "failed",
      conversation_id,
      ...chosen,
      failure_reason: latest.failure_reason,
    });
  }
  const turnInFlight = await conversationTurnInFlight(db, principal.tenant_id, conversation_id);
  const respondInFlight =
    turnInFlight &&
    latest.kind === "respond_elicitation" &&
    latest.job_id != null &&
    !latest.result &&
    !latest.failure_reason &&
    !latest.cancelled_at;
  const pending =
    detail.conversation.status === "awaiting_input" && !respondInFlight
      ? await (async () => {
          const { listElicitationsForConversation } = await import(
            "../../conversations/public/elicitation.ts"
          );
          return (await listElicitationsForConversation(principal.tenant_id, conversation_id, db))
            .filter((e) => e.status === "pending")
            .at(0);
        })()
      : undefined;

  if (latest.cancelled_at && !pending) {
    return successText({ status: "cancelled", conversation_id, ...chosen });
  }

  if (pending && opts.nativeElicitation && !latest.cancelled_at) {
    const delivered = await deliverPendingNativeElicitation({
      db,
      principal,
      pending,
      nativeElicitation: opts.nativeElicitation,
      reuse_task_id: latest.id,
    });
    if (delivered) return delivered;
  }

  if (latest.result) {
    const leanResult = projectTurnEnvelopeForClient(latest.result, {
      pending_elicitation_id: pending?.id ?? null,
    });
    if (pending) {
      return successText({
        status: "input_required",
        conversation_id,
        ...chosen,
        pending_elicitation_id: pending.id,
        input: elicitationInputForClient(pending.input),
        result: leanResult,
      });
    }
    return successText({
      status: "completed",
      conversation_id,
      ...chosen,
      ...(leanResult.committed_workflow_id
        ? { committed_workflow_id: leanResult.committed_workflow_id }
        : {}),
      result: leanResult,
    });
  }

  if (pending) {
    return successText({
      status: "input_required",
      conversation_id,
      ...chosen,
      pending_elicitation_id: pending.id,
      input: elicitationInputForClient(pending.input),
    });
  }
  if (!turnInFlight) {
    const idle = await idleReason(db, principal.tenant_id, conversation_id);
    if (idle === "question_expired")
      return idleConversation(db, principal.tenant_id, conversation_id, chosen, idle);
    return successText({
      status: "failed",
      conversation_id,
      ...chosen,
      failure_reason: "conversation_turn_ended_without_result",
    });
  }
  return workingHeartbeat(
    db,
    principal.tenant_id,
    conversation_id,
    latest.created_at.getTime(),
    chosen,
  );
}

async function idleReason(
  db: Db,
  tenant_id: string,
  conversation_id: string,
): Promise<"question_expired" | "idle"> {
  const [newest] = await listElicitationsForConversation(tenant_id, conversation_id, db);
  if (newest?.status !== "timeout") return "idle";
  const answeredLater = await conversationTurnStartedAfter(
    db,
    tenant_id,
    conversation_id,
    new Date(newest.created_at),
  );
  return answeredLater ? "idle" : "question_expired";
}

async function idleConversation(
  db: Db,
  tenant_id: string,
  conversation_id: string,
  chosen: ReturnType<typeof conversationModel>,
  known?: "question_expired" | "idle",
): Promise<HandleConversationToolResult> {
  const reason = known ?? (await idleReason(db, tenant_id, conversation_id));
  return successText({
    status: "completed",
    conversation_id,
    ...chosen,
    idle_reason: reason,
    note:
      reason === "question_expired"
        ? "No turn is running: the last question expired unanswered. Send conversation_append to continue the conversation."
        : "No turn is running. Send conversation_append to continue the conversation.",
  });
}

async function workingHeartbeat(
  db: Db,
  tenant_id: string,
  conversation_id: string,
  since_ms: number,
  chosen: ReturnType<typeof conversationModel> = {},
): Promise<HandleConversationToolResult> {
  const { latestProgressForConversation, parkedStateForConversation } = await import(
    "../tasks/store.ts"
  );
  const anchor = Number.isFinite(since_ms) ? since_ms : Date.now();

  const parked = await parkedStateForConversation(tenant_id, conversation_id, db);
  if (parked) {
    return successText({
      status: "working",
      conversation_id,
      ...chosen,
      phase: "parked",
      elapsed_ms: Math.max(0, Date.now() - anchor),
      last_action: null,
      parked_until: parked.parked_until.toISOString(),
      parked_reason: parked.parked_reason ?? "provider_usage_limit",
      resumes_in_ms: Math.max(0, parked.parked_until.getTime() - Date.now()),
      note: "The turn is not running: the LLM provider reported a usage limit and named a reset time. It resumes on its own at `parked_until` — nothing is stuck, and restarting or opening a new conversation does not help, because a new turn parks the same way. Raise the provider quota to resume sooner.",
    });
  }

  const progress = await latestProgressForConversation(tenant_id, conversation_id, db);
  return successText({
    status: "working",
    conversation_id,
    ...chosen,
    phase: progress?.phase ?? "starting",
    elapsed_ms: Math.max(0, Date.now() - anchor),
    last_action: progress?.last_action ?? null,
    ...(progress?.step ? { step: progress.step } : {}),
  });
}

function successText(obj: unknown): HandleConversationToolResult {
  return { isError: false, content: [{ type: "text", text: JSON.stringify(obj) }] };
}

function errorText(msg: string): HandleConversationToolResult {
  return { isError: true, content: [{ type: "text", text: msg }] };
}
