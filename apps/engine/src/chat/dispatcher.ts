import { typedReply } from "@shared/typed-reply.ts";
import { and, eq, like } from "drizzle-orm";
import { AuditAction, auditAwait } from "../audit/index.ts";
import { principalOrigin } from "../auth/index.ts";
import type { TurnEvent } from "../conversations/public/authoring.ts";
import {
  appendUserMessage,
  createConversation,
  describeTurnFailure,
  humanChatAnswer,
  runConversationTurn,
  type TurnFailure,
} from "../conversations/public/authoring.ts";
import {
  currentCard,
  PendingElicitationBlockedError,
} from "../conversations/public/elicitation.ts";
import {
  assertConversationWriter,
  conversationTurnId,
  registerConversationAbort,
  shareChannelThread,
  unregisterConversationAbort,
} from "../conversations/public/lifecycle.ts";
import type { RunLoopResult } from "../conversations/types.ts";
import type { Db } from "../db/index.ts";
import { chatIdentities, chatSessions, chatWorkspaces, withSystemScope } from "../db/index.ts";
import { errorFields, log, logger } from "../logging/index.ts";
import { tryAcquire } from "../notifications/index.ts";
import { recordChatDelivery } from "../observability/index.ts";
import { instrument } from "../observability/runtime-telemetry.ts";
import { recordUsageEvent } from "../stats/index.ts";
import { now } from "../utils/index.ts";
import { cockpitConversationLink, cockpitHomeLink } from "./adapters/chat-sdk/factory.ts";
import { supports } from "./adapters/chat-sdk/features.ts";
import { TurnStream } from "./adapters/chat-sdk/stream.ts";
import { answerCard, type CardAnswerCopy, decodeCardInteraction } from "./card-answers.ts";
import {
  attachChannelFiles,
  type ChannelFileScope,
  downloadChannelFiles,
  postResultFiles,
  resultFiles,
  withFileReferences,
} from "./channel-files.ts";
import {
  commandStyle,
  parseChatCommand,
  runPrompt,
  statusSummary,
  supportPrompt,
} from "./commands.ts";
import { tenantLanguage } from "./decisions/persistence/subject.ts";
import type { Acknowledgement, ChannelGateway } from "./gateway.ts";
import { HostedChatOwnershipRequired, requiresHostedChatOwnership } from "./hosted-ownership.ts";
import { CHANNEL_NOTICES, type ChannelNotices } from "./i18n/channel-notices.ts";
import { intakeReviewHandoff } from "./intake-handoff.ts";
import { rememberCardMessage } from "./persistence/card-messages.ts";
import { resolveChatPrincipal } from "./principal.ts";
import { chatThreadVisibility } from "./thread-visibility.ts";
import { acknowledge, keepTyping } from "./turn-feedback.ts";

export type { DispatchOutcome, HandleChatEventOpts } from "./dispatcher-types.ts";

import { withConversationTurnLock } from "../conversations/public/lifecycle.ts";
import type { DispatchOutcome, HandleChatEventOpts } from "./dispatcher-types.ts";
import { CHAT_RATES, type ChatEvent, type ChatPlatform } from "./types.ts";

export interface DispatcherDeps {
  db: Db;
  adapter: ChannelGateway;
}

interface ChatUsageContext {
  tenantId: string | null;
  actorId: string | null;
  sessionId: string | null;
}

interface SendOptions {
  skipRateLimit?: boolean;
}

function consumeInteractiveSlot(
  platform: string,
  key: { tenant_id: string; workspace_id: string; channel_id: string },
): void {
  const platformRate = CHAT_RATES[platform as ChatPlatform]?.per_minute;
  if (!platformRate || platformRate <= 0) return;
  const gate = tryAcquire(key, platformRate, 1);
  if (!gate.ok) {
    recordChatDelivery({ platform, status: "rate_limited" });
    logger.warn({
      module: "chat",
      action: "outbound.interactive_over_budget",
      msg: "interactive card sent past the token bucket — load-bearing message, not dropped",
      platform,
      tenant_id: key.tenant_id,
      workspace_id: key.workspace_id,
      channel: key.channel_id,
      per_minute: platformRate,
      retry_after_ms: gate.retryAfterMs,
    });
  }
}

async function sendTracked(
  adapter: ChannelGateway,
  platform: string,
  delivery: Parameters<ChannelGateway["send"]>[0],
  opts: SendOptions = {},
): Promise<{ platform_message_id: string }> {
  const platformRate = CHAT_RATES[platform as ChatPlatform]?.per_minute;
  if (!opts.skipRateLimit && platformRate && platformRate > 0) {
    const gate = tryAcquire(
      {
        tenant_id: delivery.tenant_id,
        workspace_id: delivery.workspace_id,
        channel_id: delivery.channel_id,
      },
      platformRate,
      1,
    );
    if (!gate.ok) {
      recordChatDelivery({ platform, status: "rate_limited" });
      logger.warn({
        module: "chat",
        action: "outbound.rate_limited",
        msg: "chat adapter send rate-limited by token bucket",
        platform,
        tenant_id: delivery.tenant_id,
        workspace_id: delivery.workspace_id,
        channel: delivery.channel_id,
        per_minute: platformRate,
        retry_after_ms: gate.retryAfterMs,
      });
      return { platform_message_id: "rate_limited" };
    }
  }
  const outgoing = delivery;
  try {
    const out = await instrument({
      module: "chat",
      action: "outbound.send",
      fields: { platform, channel: outgoing.channel_id, tenant_id: outgoing.tenant_id },
      fn: () => adapter.send(outgoing),
    });
    recordChatDelivery({ platform, status: "delivered" });
    log.chat.outbound.delivered({
      platform,
      channel: delivery.channel_id,
      platform_message_id: out.platform_message_id,
    });
    return out;
  } catch (err) {
    recordChatDelivery({ platform, status: "failed" });
    logger.error({
      module: "chat",
      action: "outbound.failed",
      msg: "chat adapter send failed",
      platform,
      channel: delivery.channel_id,
      ...errorFields(err),
    });
    throw err;
  }
}

export async function deliver(
  adapter: ChannelGateway,
  delivery: Parameters<ChannelGateway["send"]>[0],
): Promise<{ platform_message_id: string }> {
  return await sendTracked(adapter, adapter.platform, delivery, { skipRateLimit: true });
}

export async function deliverChatReply(
  adapter: ChannelGateway,
  platform: string,
  delivery: Parameters<ChannelGateway["send"]>[0],
): Promise<{ platform_message_id: string }> {
  return await sendTracked(adapter, platform, delivery);
}

export function extractAssistantText(outcome: RunLoopResult): string | null {
  let lastAssistant: string | null = null;
  let deltas: string[] | null = null;
  for (const e of outcome.events) {
    if (e.type === "message" && e.role === "assistant") {
      const content = e.content as { text?: unknown } | string | null | undefined;
      if (typeof content === "string") {
        lastAssistant = content.trim() || null;
      } else if (content && typeof content === "object" && typeof content.text === "string") {
        lastAssistant = (content.text as string).trim() || null;
      }
    } else if (e.type === "text_delta" && typeof e.text === "string") {
      if (deltas === null) deltas = [];
      deltas.push(e.text);
    }
  }
  if (lastAssistant !== null) return lastAssistant;
  if (deltas !== null) {
    const joined = deltas.join("").trim();
    return joined || null;
  }
  return null;
}

type ChannelTurn = { outcome: RunLoopResult } | { failure: TurnFailure };

async function runTurnForChannel(run: () => Promise<RunLoopResult>): Promise<ChannelTurn> {
  try {
    return { outcome: await run() };
  } catch (err) {
    if (err instanceof PendingElicitationBlockedError) throw err;
    const failure = describeTurnFailure(err);
    if (failure.code === "internal") throw err;
    return { failure };
  }
}

export async function handleChatEvent(
  deps: DispatcherDeps,
  ev: ChatEvent,
  opts: HandleChatEventOpts = {},
): Promise<DispatchOutcome> {
  const startedAt = now();
  const usage: ChatUsageContext = { tenantId: null, actorId: null, sessionId: null };
  try {
    const outcome = await instrument({
      module: "chat",
      action: "inbound.dispatch",
      fields: { platform: ev.platform, workspace_id: ev.workspace_id },
      fn: () => handleChatEventImpl(deps, ev, opts, usage),
    });
    await settleReceipt(deps, ev, usage.tenantId, outcome.turn_failed ? "failed" : "done");
    if (usage.tenantId) {
      const durationMs = now() - startedAt;
      recordUsageEvent(deps.db, {
        tenantId: usage.tenantId,
        surface: "chat",
        operation: `event/${ev.kind}`,
        method: "EVENT",
        outcome:
          outcome.status === "ignored"
            ? "ignored"
            : outcome.status === "workspace_not_found"
              ? "not_found"
              : outcome.status === "rejected"
                ? "denied"
                : "success",
        trafficClass: ev.traffic_class ?? "organic",
        requestSource: "chat",
        actorId: usage.actorId,
        sessionId: usage.sessionId,
        durationMs,
        platform: ev.platform,
        responseMode: opts.replyDelivery === "capture" ? "sync" : "async",
      });
      if (outcome.conversation_id) {
        recordUsageEvent(deps.db, {
          tenantId: usage.tenantId,
          surface: "conversations",
          operation: "chat/turn",
          method: "EVENT",
          outcome: outcome.status === "rejected" ? "denied" : "success",
          trafficClass: ev.traffic_class ?? "organic",
          requestSource: "chat",
          actorId: usage.actorId,
          sessionId: outcome.conversation_id,
          durationMs,
          platform: ev.platform,
          responseMode: opts.replyDelivery === "capture" ? "sync" : "async",
          taskPhase: outcome.loop?.status === "awaiting_input" ? "input_required" : "completed",
        });
      }
    }
    return outcome;
  } catch (err) {
    if (usage.tenantId) {
      recordUsageEvent(deps.db, {
        tenantId: usage.tenantId,
        surface: "chat",
        operation: `event/${ev.kind}`,
        method: "EVENT",
        outcome: "server_error",
        trafficClass: ev.traffic_class ?? "organic",
        requestSource: "chat",
        actorId: usage.actorId,
        sessionId: usage.sessionId,
        durationMs: now() - startedAt,
        platform: ev.platform,
        responseMode: opts.replyDelivery === "capture" ? "sync" : "async",
      });
    }
    await settleReceipt(deps, ev, usage.tenantId, "failed");
    throw err;
  }
}

async function settleReceipt(
  deps: DispatcherDeps,
  ev: ChatEvent,
  tenant_id: string | null,
  state: Acknowledgement,
): Promise<void> {
  await acknowledge(deps.adapter, replyTarget(ev, tenant_id ?? ""), ev.message_id, state);
}

async function answerTypedReply(args: {
  deps: DispatcherDeps;
  ev: ChatEvent;
  tenant_id: string;
  user_id: string;
  conversation_id: string;
  prompt: string;
  pending: { id: string; tool_name: string; summary: string; input?: unknown };
  copy: CardAnswerCopy;
}): Promise<RunLoopResult | null> {
  const { deps, ev, tenant_id, user_id, conversation_id, prompt, pending } = args;
  const reply = typedReply(pending, prompt);
  const notify = (text: string) =>
    sendTracked(deps.adapter, ev.platform, {
      tenant_id,
      workspace_id: ev.workspace_id,
      channel_id: ev.channel_id,
      ...(ev.thread_id ? { thread_id: ev.thread_id } : {}),
      kind: "ephemeral",
      user_id: ev.user_id,
      text,
    });
  if (reply.kind === "refused") {
    await notify(args.copy.notices.secretInChat).catch(() => {});
    return null;
  }
  if (reply.kind !== "answer") return null;
  const answered = await answerCard(
    deps.db,
    {
      tenant_id,
      user_id,
      conversation_id,
      card_id: pending.id,
      request: { action: "answer", output: reply.output },
    },
    notify,
    args.copy,
  );
  return answered.kind === "answered" ? answered.result : null;
}

async function handleChatEventImpl(
  deps: DispatcherDeps,
  ev: ChatEvent,
  opts: HandleChatEventOpts = {},
  usage?: ChatUsageContext,
): Promise<DispatchOutcome> {
  const { db, adapter } = deps;

  // tenant-filter:exempt — platform/workspace_id lookup pre-tenant
  const [workspace] = await withSystemScope(db, "chat workspace lookup by platform id", (tx) =>
    tx
      .select()
      .from(chatWorkspaces)
      .where(
        and(
          eq(chatWorkspaces.platform, ev.platform),
          eq(chatWorkspaces.workspace_id, ev.workspace_id),
        ),
      )
      .limit(1),
  );
  if (!workspace) return { status: "workspace_not_found" };
  const tenant_id = workspace.tenant_id;
  if (await requiresHostedChatOwnership(db, tenant_id)) {
    await auditAwait(
      {
        tenant_id,
        actor_type: "system",
        action: AuditAction.CHAT_MESSAGE_DENIED,
        resource_type: "chat_workspace",
        resource_id: workspace.id,
        result: "denied",
        reason: "hosted_ownership_proof_required",
      },
      db,
    );
    return { status: "rejected", reply_text: new HostedChatOwnershipRequired().message };
  }
  if (usage) {
    usage.tenantId = tenant_id;
    usage.sessionId = `${workspace.id}:${ev.thread_id ?? ev.channel_id}`;
  }

  if (ev.kind === "system") {
    if (ev.system_event === "removed_from_space") {
      const dropped = await db
        .delete(chatSessions)
        .where(
          and(
            eq(chatSessions.tenant_id, tenant_id),
            eq(chatSessions.workspace_id, workspace.id),
            like(chatSessions.thread_id, `${ev.channel_id}%`),
          ),
        )
        .returning({ id: chatSessions.id });
      logger.info({
        module: "chat",
        action: "system_event.removed_from_space",
        msg: "app removed from space — dropped its session bindings",
        tenant_id,
        platform: ev.platform,
        channel_id: ev.channel_id,
        dropped_sessions: dropped.length,
      });
    } else {
      logger.debug({
        module: "chat",
        action: "system_event.ignored",
        msg: "non-conversational platform event acked and ignored",
        tenant_id,
        platform: ev.platform,
        channel_id: ev.channel_id,
        system_event: ev.system_event ?? "unknown",
      });
    }
    return { status: "ignored" };
  }

  // tenant-filter:exempt — platform user-identity lookup pre-tenant
  const [identity] = await db
    .select()
    .from(chatIdentities)
    .where(
      and(
        eq(chatIdentities.platform, ev.platform),
        eq(chatIdentities.workspace_id, ev.workspace_id),
        eq(chatIdentities.platform_user_id, ev.user_id),
      ),
    )
    .limit(1);
  const denyReason =
    identity === undefined
      ? "identity_not_linked"
      : identity.tenant_id !== tenant_id
        ? "identity_tenant_mismatch"
        : null;
  if (denyReason !== null) {
    try {
      await sendTracked(adapter, ev.platform, {
        tenant_id,
        workspace_id: ev.workspace_id,
        channel_id: ev.channel_id,
        ...(ev.thread_id ? { thread_id: ev.thread_id } : {}),
        kind: "ephemeral",
        user_id: ev.user_id,
        text:
          "Your chat account isn't linked to a subkit user. Ask a tenant admin " +
          "to link it via `POST /v1/chat/identities`.",
      });
    } catch {}
    await auditAwait(
      {
        tenant_id,
        actor_type: "system",
        actor_id: null,
        action: AuditAction.CHAT_MESSAGE_DENIED,
        resource_type: "chat_message",
        resource_id: null,
        result: "denied",
        reason: denyReason,
        metadata: {
          platform: ev.platform,
          workspace_id: ev.workspace_id,
          platform_user_id: ev.user_id,
          kind: ev.kind,
        },
      },
      db,
    );
    return { status: "ignored" };
  }
  if (!identity) throw new Error("dispatcher: identity is unexpectedly undefined after deny check");
  const user_id = identity.user_id;
  if (usage) usage.actorId = user_id;

  await auditAwait(
    {
      tenant_id,
      actor_type: "user",
      actor_id: user_id,
      action: AuditAction.CHAT_MESSAGE_RECEIVED,
      resource_type: "chat_message",
      resource_id: null,
      result: "success",
      metadata: {
        platform: ev.platform,
        workspace_id: ev.workspace_id,
        kind: ev.kind,
      },
    },
    db,
  );

  const target = replyTarget(ev, tenant_id);
  const locale = await withSystemScope(db, "chat notice locale", (tx) =>
    tenantLanguage(tx, tenant_id),
  );
  const notices = CHANNEL_NOTICES[locale];
  const privately = (text: string) =>
    sendTracked(adapter, ev.platform, { ...target, kind: "ephemeral", user_id: ev.user_id, text });

  const tellClosed = () =>
    privately(notices.cardClosed).catch((error: unknown) =>
      logger.debug({
        module: "chat",
        action: "interaction.closed_notice_failed",
        msg: "could not tell the person that the card is closed",
        platform: ev.platform,
        tenant_id,
        ...errorFields(error),
      }),
    );

  if (ev.kind === "interaction" && ev.interaction) {
    const decoded = await decodeCardInteraction(
      { db, tenant_id, workspace_row_id: workspace.id },
      ev.interaction,
    );
    if (!decoded) {
      if (ev.interaction.value) await tellClosed();
      return { status: "ignored" };
    }
    const answered = await answerCard(db, { tenant_id, user_id, ...decoded }, privately, {
      notices,
      style: commandStyle(ev.platform),
    });
    if (answered.kind === "settled") await tellClosed();
    if (answered.kind !== "answered")
      return { status: "ignored", conversation_id: decoded.conversation_id };
    const confirmed = decoded.request.output?.confirmed;
    const delivered = await deliverTurn(
      deps,
      ev,
      { tenant_id, workspace_row_id: workspace.id, user_id, notices },
      decoded.conversation_id,
      { outcome: answered.result },
      opts,
      null,
    );
    return {
      ...delivered,
      status:
        confirmed === true
          ? "approved"
          : confirmed === false || decoded.request.action === "cancel"
            ? "rejected"
            : "ok",
    };
  }

  const rawText = ev.text ?? "";
  const parsed = parseChatCommand(rawText);
  const style = commandStyle(ev.platform);
  const chatPrincipal = await resolveChatPrincipal(db, tenant_id, user_id);

  if (parsed?.verb === "new") {
    const threadKey = ev.thread_id ?? `${ev.channel_id}:root`;
    await db
      .delete(chatSessions)
      .where(
        and(
          eq(chatSessions.tenant_id, tenant_id),
          eq(chatSessions.workspace_id, workspace.id),
          eq(chatSessions.thread_id, threadKey),
        ),
      );
    await privately(notices.reset);
    return { status: "ok" };
  }

  if (parsed?.verb === "status") {
    const summary = await statusSummary(
      db,
      chatPrincipal,
      (more) => notices.statusMore(more, cockpitHomeLink()),
      locale,
    );
    await privately(summary);
    return { status: "ok" };
  }

  let prompt: string | null = null;
  if (parsed?.verb === "chat") {
    prompt = parsed.prompt;
  } else if (parsed?.verb === "run") {
    if (!parsed.workflow) {
      await privately(notices.runUsage(style));
      return { status: "help" };
    }
    prompt = runPrompt(parsed);
  } else if (parsed?.verb === "support") {
    if (!parsed.problem) {
      await privately(notices.supportUsage(style));
      return { status: "help" };
    }
    prompt = supportPrompt(parsed.problem);
  } else if (parsed === null && ev.kind === "mention") {
    prompt = rawText.replace(/^<@[A-Za-z0-9]+>\s*/, "").trim();
  }

  const fileScope: ChannelFileScope = {
    gateway: adapter,
    link: { db, tenant_id, principal: chatPrincipal, request_source: "chat" },
    notices,
    notify: privately,
  };
  const downloaded =
    prompt !== null && ev.attachments?.length
      ? await downloadChannelFiles(fileScope, ev.attachments)
      : [];

  if (!prompt && downloaded.length === 0) {
    await privately(notices.help(style));
    return { status: "help" };
  }
  const typed = prompt ?? "";
  const withFiles = async (conversation_id: string) => {
    const references = await attachChannelFiles(fileScope, conversation_id, downloaded);
    return withFileReferences(typed, references) || downloaded.map((file) => file.name).join("\n");
  };

  const threadKey = ev.thread_id ?? `${ev.channel_id}:root`;
  const [existing] = await db
    .select()
    .from(chatSessions)
    .where(
      and(
        eq(chatSessions.tenant_id, tenant_id),
        eq(chatSessions.workspace_id, workspace.id),
        eq(chatSessions.thread_id, threadKey),
      ),
    )
    .limit(1);

  const visibility = chatThreadVisibility(ev);
  const workspace_row_id = workspace.id;
  const stopTyping = keepTyping(adapter, target);
  try {
    const delivered = await converse();
    return delivered.failed ? { ...delivered.outcome, turn_failed: true } : delivered.outcome;
  } finally {
    stopTyping();
  }

  async function converse(): Promise<{ outcome: DispatchOutcome; failed: boolean }> {
    let conversation_id: string;
    let turn: ChannelTurn;
    const stream =
      opts.replyDelivery !== "capture" && adapter.stream && supports(adapter.features, "streaming")
        ? new TurnStream()
        : null;
    const streaming =
      stream && adapter.stream
        ? adapter.stream(target, stream).catch((error: unknown) => {
            logger.warn({
              module: "chat",
              action: "outbound.stream_failed",
              msg: "streaming the turn failed; the reply is posted at the end",
              platform: ev.platform,
              ...errorFields(error),
            });
            return null;
          })
        : null;
    const finishStream = async () => {
      stream?.close();
      return (await streaming) !== null && (stream?.text.trim().length ?? 0) > 0;
    };
    let created: Awaited<ReturnType<typeof createConversation>> | null = null;
    if (existing) {
      conversation_id = existing.conversation_id;
      if (visibility === "team") await shareChannelThread(db, tenant_id, conversation_id);
    } else {
      created = await createConversation(
        {
          tenant_id,
          actor_id: user_id,
          principal: chatPrincipal,
          ...(downloaded.length === 0 ? { initial_message: typed } : {}),
          origin_client: principalOrigin(chatPrincipal) ?? `chat:${ev.platform}`,
          surface: "chat",
          visibility,
        },
        db,
      );
      conversation_id = created.conversation.id;
      await db.insert(chatSessions).values({
        tenant_id,
        workspace_id: workspace_row_id,
        thread_id: threadKey,
        conversation_id,
      });
    }
    if (!created || downloaded.length > 0) {
      try {
        turn = await runTurnForChannel(() =>
          withConversationTurnLock(tenant_id, conversation_id, async () => {
            await assertConversationWriter(db, {
              tenant_id,
              conversation_id,
              actor_id: user_id,
              principal: chatPrincipal,
              write_via: "chat_thread",
            });
            const message = downloaded.length > 0 ? await withFiles(conversation_id) : typed;
            const turnAbortCtrl = await registerConversationAbort(tenant_id, conversation_id, db);
            try {
              const appended = await appendUserMessage(
                {
                  tenant_id,
                  conversation_id,
                  actor_id: user_id,
                  principal: chatPrincipal,
                  message,
                  write_via: "chat_thread",
                  turn_id: conversationTurnId(turnAbortCtrl),
                },
                db,
              );
              const result = await runConversationTurn(
                {
                  tenant_id,
                  conversation_id,
                  actor_id: user_id,
                  principal: chatPrincipal,
                  user_message: appended.message,
                  write_via: "chat_thread",
                  answer_actor: humanChatAnswer(chatPrincipal),
                  user_memory: appended.user_memory,
                  turn_abort_ctrl: turnAbortCtrl,
                  surface: "chat",
                  ...(stream ? { onEvent: (event: TurnEvent) => stream.push(event) } : {}),
                },
                db,
              );
              return result.result;
            } finally {
              await unregisterConversationAbort(tenant_id, conversation_id, turnAbortCtrl);
            }
          }),
        );
      } catch (err) {
        if (!(err instanceof PendingElicitationBlockedError)) throw err;
        await finishStream();
        const resumed = await answerTypedReply({
          deps,
          ev,
          tenant_id,
          user_id,
          conversation_id,
          prompt: typed,
          pending: err.pending_elicitation,
          copy: { notices, style },
        });
        if (resumed === null) return { outcome: { status: "ok", conversation_id }, failed: false };
        turn = { outcome: resumed };
      }
    } else {
      const fresh = created;
      turn = await runTurnForChannel(() =>
        withConversationTurnLock(tenant_id, conversation_id, async () => {
          const turnAbortCtrl = await registerConversationAbort(tenant_id, conversation_id, db);
          try {
            const result = await runConversationTurn(
              {
                tenant_id,
                conversation_id,
                actor_id: user_id,
                principal: chatPrincipal,
                user_message: fresh.initial_message ?? "",
                answer_actor: humanChatAnswer(chatPrincipal),
                user_memory: fresh.user_memory,
                turn_abort_ctrl: turnAbortCtrl,
                surface: "chat",
                ...(stream ? { onEvent: (event: TurnEvent) => stream.push(event) } : {}),
              },
              db,
            );
            return result.result;
          } finally {
            await unregisterConversationAbort(tenant_id, conversation_id, turnAbortCtrl);
          }
        }),
      );
    }

    const streamed = await finishStream();
    const outcome = await deliverTurn(
      deps,
      ev,
      { tenant_id, workspace_row_id, user_id, notices },
      conversation_id,
      turn,
      opts,
      streamed ? stream : null,
    );
    return { outcome, failed: "failure" in turn };
  }
}

function replyTarget(ev: ChatEvent, tenant_id: string) {
  return {
    tenant_id,
    workspace_id: ev.workspace_id,
    channel_id: ev.channel_id,
    ...(ev.thread_id ? { thread_id: ev.thread_id } : {}),
  };
}

interface DeliveryScope {
  readonly tenant_id: string;
  readonly workspace_row_id: string;
  readonly user_id: string;
  readonly notices: ChannelNotices;
}

async function deliverResultFiles(
  deps: DispatcherDeps,
  ev: ChatEvent,
  scope: DeliveryScope,
  conversation_id: string,
  outcome: RunLoopResult,
): Promise<void> {
  const files = resultFiles(outcome);
  if (files.length === 0) return;
  const { db, adapter } = deps;
  const target = replyTarget(ev, scope.tenant_id);
  const principal = await resolveChatPrincipal(db, scope.tenant_id, scope.user_id);
  await postResultFiles(
    {
      gateway: adapter,
      notices: scope.notices,
      link: { db, tenant_id: scope.tenant_id, principal, request_source: "chat" },
    },
    target,
    files,
    (text) => sendTracked(adapter, ev.platform, { ...target, kind: "message", text }),
    cockpitConversationLink(conversation_id),
  ).catch((error: unknown) =>
    logger.warn({
      module: "chat",
      action: "outbound.result_files_failed",
      msg: "result files could not be posted to the channel",
      platform: ev.platform,
      tenant_id: scope.tenant_id,
      conversation_id,
      ...errorFields(error),
    }),
  );
}

async function deliverTurn(
  deps: DispatcherDeps,
  ev: ChatEvent,
  scope: DeliveryScope,
  conversation_id: string,
  turn: ChannelTurn,
  opts: HandleChatEventOpts,
  streamed: TurnStream | null,
): Promise<DispatchOutcome> {
  const { db, adapter } = deps;
  const { tenant_id } = scope;
  if ("failure" in turn) {
    logger.warn({
      module: "chat",
      action: "dispatcher.turn_failed_reply",
      msg: "turn failed before an answer; the failure text is the channel reply",
      tenant_id,
      conversation_id,
      failure_code: turn.failure.code,
      ...(turn.failure.timeout ? { timeout_phase: turn.failure.timeout.phase } : {}),
    });
    if (opts.replyDelivery === "capture")
      return {
        status: "ok",
        conversation_id,
        approval_sent: false,
        reply_text: turn.failure.message,
      };
    await sendTracked(adapter, ev.platform, {
      ...replyTarget(ev, tenant_id),
      kind: "message",
      text: turn.failure.message,
    });
    return { status: "ok", conversation_id, approval_sent: false, reply_text: null };
  }
  const outcome = turn.outcome;
  let approval_sent = false;
  let captured_reply_text: string | null = null;
  if (outcome.status === "awaiting_input" && outcome.pending_elicitation_id) {
    const card = await currentCard(db, {
      tenant_id,
      conversation_id,
      card_id: outcome.pending_elicitation_id,
    });
    consumeInteractiveSlot(ev.platform, replyTarget(ev, tenant_id));
    try {
      if (card && adapter.postCard) {
        const posted = await adapter.postCard(replyTarget(ev, tenant_id), card);
        await rememberCardMessage(db, {
          tenant_id,
          card_id: card.id,
          workspace_row_id: scope.workspace_row_id,
          thread_id: posted.thread_id ?? ev.channel_id,
          message_id: posted.platform_message_id,
        });
      } else
        await adapter.send({
          ...replyTarget(ev, tenant_id),
          kind: "message",
          text: card?.question ?? card?.summary ?? scope.notices.inputRequired,
        });
      recordChatDelivery({ platform: ev.platform, status: "delivered" });
    } catch (err) {
      recordChatDelivery({ platform: ev.platform, status: "failed" });
      throw err;
    }
    approval_sent = true;
  } else {
    const extracted = extractAssistantText(outcome);
    if (extracted === null && outcome.status !== "committed") {
      logger.warn({
        module: "chat",
        action: "dispatcher.no_reply_text",
        msg: "turn produced no assistant text and no `text_delta` events — likely loop regression",
        tenant_id,
        conversation_id,
        outcome_status: outcome.status,
        event_count: outcome.events.length,
      });
    }
    const baseReply =
      extracted ??
      (outcome.status === "committed" ? scope.notices.committed : scope.notices.thinking);
    const handoff = intakeReviewHandoff(outcome, conversation_id, undefined, scope.notices);
    if (opts.replyDelivery === "capture") {
      captured_reply_text = handoff ? `${baseReply}\n\n${handoff}` : baseReply;
    } else if (streamed) {
      if (handoff)
        await sendTracked(adapter, ev.platform, {
          ...replyTarget(ev, tenant_id),
          kind: "message",
          text: handoff,
        });
    } else {
      await sendTracked(adapter, ev.platform, {
        ...replyTarget(ev, tenant_id),
        kind: "message",
        text: handoff ? `${baseReply}\n\n${handoff}` : baseReply,
      });
    }
    if (opts.replyDelivery !== "capture")
      await deliverResultFiles(deps, ev, scope, conversation_id, outcome);
  }
  return {
    status: "ok",
    conversation_id,
    approval_sent,
    loop: outcome,
    reply_text: captured_reply_text,
  };
}
