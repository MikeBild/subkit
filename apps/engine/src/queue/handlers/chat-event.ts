import { and, eq } from "drizzle-orm";
import type { Job, PgBoss } from "pg-boss";
import {
  AuditAction,
  auditAwait,
  ChatMessageDeniedMetadataSchema,
  SYSTEM_TENANT_ID,
} from "../../audit/index.ts";
import type {
  ChannelGateway,
  ChatAdapterRegistry,
  ChatPlatform,
  ChatReplyJob,
} from "../../chat/index.ts";
import {
  buildGoogleChatAdapterFromConfig,
  ChatEventJobSchema,
  ChatReplyJobSchema,
  deliverDeferredReply,
  ensureChatRegistryHydrated,
  ensureDmAutoRegistration,
  findTelegramBot,
  gatewayBinding,
  handleChatEvent,
  markChatEventSeen,
  PLATFORM_HAS_GLOBAL_USER_IDS,
  TelegramGateway,
} from "../../chat/index.ts";
import { getConfig } from "../../config/index.ts";
import type { Db } from "../../db/index.ts";
import { chatWorkspaces, withSystemScope, withTenantScope } from "../../db/index.ts";
import { beginTenantWork } from "../../execution/index.ts";
import { assertTenantActive } from "../../identity/index.ts";
import { log, logger } from "../../logging/index.ts";
import { tryAcquire } from "../../notifications/index.ts";
import { chatReplyEnqueuer } from "../chat-reply.ts";
import { CHAT_EVENT_QUEUE, type ChatEventJob } from "../queues.ts";

interface RegisterChatEventOptions {
  boss: PgBoss;
  db: Db;
  chatRegistry: ChatAdapterRegistry;
}

async function adapterFor(
  opts: Pick<RegisterChatEventOptions, "db" | "chatRegistry">,
  tenant_id: string,
  at: { platform: ChatPlatform; workspace_id: string },
): Promise<ChannelGateway> {
  const { db, chatRegistry } = opts;
  const key = { tenant_id, platform: at.platform, workspace_id: at.workspace_id };
  let adapter = chatRegistry.get(key);
  if (at.platform === "telegram" && adapter instanceof TelegramGateway) {
    const botId = at.workspace_id.split(":", 1)[0] ?? "";
    const bot = await withSystemScope(db, "check current Telegram adapter", (tx) =>
      findTelegramBot(tx, tenant_id, botId),
    );
    if (!bot || bot.vault_item_id !== adapter.vault_item_id) adapter = null;
  }
  if (!adapter) {
    await ensureChatRegistryHydrated(db, chatRegistry, { force: true });
    adapter = chatRegistry.get(key);
  }
  if (!adapter) {
    throw new Error(
      `chat.event: no adapter registered for tenant=${tenant_id} platform=${at.platform} workspace=${at.workspace_id}`,
    );
  }
  return adapter;
}

async function deliverQueuedReply(
  job: Job<unknown>,
  data: ChatReplyJob,
  opts: RegisterChatEventOptions,
): Promise<void> {
  const { db } = opts;
  const { platform, target } = data.reply;
  const [workspace] = await withTenantScope(db, data.tenant_id, (tx) =>
    tx
      .select({ id: chatWorkspaces.id })
      .from(chatWorkspaces)
      .where(
        and(
          eq(chatWorkspaces.tenant_id, data.tenant_id),
          eq(chatWorkspaces.platform, platform),
          eq(chatWorkspaces.workspace_id, target.workspace_id),
        ),
      )
      .limit(1),
  );
  if (!workspace) return;
  const finishTenantWork = beginTenantWork(data.tenant_id);
  try {
    await assertTenantActive(data.tenant_id, db);
    const adapter = await adapterFor(opts, data.tenant_id, {
      platform,
      workspace_id: target.workspace_id,
    });
    const status = await deliverDeferredReply(
      { db, adapter, enqueueReply: chatReplyEnqueuer(() => opts.boss) },
      workspace.id,
      data,
    );
    log.queue.job.completed({
      msg: "chat reply delivery completed",
      queue: CHAT_EVENT_QUEUE,
      job_id: job.id,
      platform,
      status,
    });
  } finally {
    finishTenantWork();
  }
}

async function handleOne(job: Job<ChatEventJob>, opts: RegisterChatEventOptions): Promise<void> {
  const { db, chatRegistry } = opts;
  const queued = ChatReplyJobSchema.safeParse(job.data);
  if (queued.success) return deliverQueuedReply(job, queued.data, opts);
  const validation = ChatEventJobSchema.safeParse(job.data);
  if (!validation.success) {
    logger.warn({
      module: "queue",
      action: "chat_event.invalid_job",
      msg: "chat.event job failed schema validation — dropping",
      job_id: job.id,
      issues: validation.error.issues.map((i) => i.message),
    });
    return;
  }
  const event = job.data.event;
  const started = Date.now();
  log.queue.job.dequeued({
    msg: "chat.event job dequeued",
    queue: CHAT_EVENT_QUEUE,
    job_id: job.id,
    platform: event.platform,
    workspace_id_native: event.workspace_id,
    kind: event.kind,
  });

  // Resolve workspace row → tenant + UUID. tenant-filter:exempt —
  // platform/workspace_id lookup pre-tenant; the dispatcher repeats
  // this lookup, which is harmless and keeps the dispatcher portable.
  let [workspace] = await withSystemScope(db, "chat workspace lookup by platform id", (tx) =>
    tx
      .select()
      .from(chatWorkspaces)
      .where(
        and(
          eq(chatWorkspaces.platform, event.platform),
          eq(chatWorkspaces.workspace_id, event.workspace_id),
        ),
      )
      .limit(1),
  );
  if (!workspace) {
    const auto = await ensureDmAutoRegistration(db, event);
    if ("workspace" in auto) {
      workspace = auto.workspace;
      if (event.platform === "google_chat") {
        const google = getConfig().platform.googlechat;
        if (google.client_email && google.private_key && google.audience) {
          const adapter = buildGoogleChatAdapterFromConfig(google, {
            binding: await gatewayBinding(db, workspace.tenant_id, workspace.id),
          });
          chatRegistry.register(
            {
              tenant_id: workspace.tenant_id,
              platform: "google_chat",
              workspace_id: workspace.workspace_id,
            },
            adapter,
          );
          chatRegistry.registerFallback("google_chat", adapter);
        }
      }
    } else {
      log.queue.job.completed({
        msg: "chat.event dropped — unknown workspace",
        queue: CHAT_EVENT_QUEUE,
        job_id: job.id,
        platform: event.platform,
        workspace_id_native: event.workspace_id,
        duration_ms: Date.now() - started,
      });
      await auditAwait(
        {
          tenant_id: SYSTEM_TENANT_ID,
          actor_type: "system",
          actor_id: null,
          action: AuditAction.CHAT_MESSAGE_DENIED,
          resource_type: "chat_message",
          resource_id: null,
          result: "denied",
          reason:
            auto.denied === "not_dm_autoregistrable" ? "workspace_not_installed" : auto.denied,
          metadata: ChatMessageDeniedMetadataSchema.parse({
            platform: event.platform,
            workspace_id_native: event.workspace_id,
            event_key: event.event_key ?? null,
            kind: event.kind,
            sender_platform_user_id: PLATFORM_HAS_GLOBAL_USER_IDS[event.platform]
              ? event.user_id
              : null,
            space_display_name: event.space_display_name ?? null,
          }),
        },
        db,
      );
      const wantsReply =
        event.channel_id.length > 0 &&
        (event.kind === "mention" ||
          event.kind === "slash_command" ||
          (event.kind === "system" && event.system_event === "added_to_space"));
      if (wantsReply) {
        const fallback = chatRegistry.getFallback(event.platform);
        if (fallback) {
          const gate = tryAcquire(
            {
              tenant_id: "unregistered",
              workspace_id: event.workspace_id,
              channel_id: event.channel_id,
            },
            1,
            1,
          );
          if (gate.ok) {
            try {
              await fallback.send({
                tenant_id: SYSTEM_TENANT_ID,
                workspace_id: event.workspace_id,
                channel_id: event.channel_id,
                ...(event.thread_id ? { thread_id: event.thread_id } : {}),
                kind: "message",
                text: "This space isn't connected to subkit yet. Ask an admin to install the subkit app here to start using it.",
              });
            } catch (err) {
              logger.debug({
                module: "chat",
                action: "chat_event.fallback_reply_failed",
                msg: "unregistered-space fallback reply failed — expected for workspace-scoped tokens",
                platform: event.platform,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
        }
      }
      return;
    }
  }

  const finishTenantWork = beginTenantWork(workspace.tenant_id);
  try {
    await assertTenantActive(workspace.tenant_id, db);
    const adapter = await adapterFor(opts, workspace.tenant_id, event);
    if (event.event_key) {
      const fresh = await markChatEventSeen(db, {
        tenant_id: workspace.tenant_id,
        workspace_id: workspace.id,
        platform_event_id: event.event_key,
      });
      if (!fresh) {
        log.queue.job.completed({
          msg: "chat.event dropped — duplicate (replay)",
          queue: CHAT_EVENT_QUEUE,
          job_id: job.id,
          platform: event.platform,
          event_key: event.event_key,
          duration_ms: Date.now() - started,
        });
        await auditAwait(
          {
            tenant_id: workspace.tenant_id,
            actor_type: "system",
            actor_id: null,
            action: AuditAction.CHAT_MESSAGE_DENIED,
            resource_type: "chat_message",
            resource_id: null,
            result: "denied",
            reason: "replay",
            metadata: {
              platform: event.platform,
              workspace_id: event.workspace_id,
              event_key: event.event_key,
              kind: event.kind,
            },
          },
          db,
        );
        return;
      }
    }

    try {
      const outcome = await handleChatEvent(
        { db, adapter, enqueueReply: chatReplyEnqueuer(() => opts.boss) },
        event,
      );
      log.queue.job.completed({
        msg: "chat.event job completed",
        queue: CHAT_EVENT_QUEUE,
        job_id: job.id,
        platform: event.platform,
        status: outcome.status,
        conversation_id: outcome.conversation_id ?? null,
        duration_ms: Date.now() - started,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.queue.job.failed({
        msg: "chat.event job failed",
        queue: CHAT_EVENT_QUEUE,
        job_id: job.id,
        platform: event.platform,
        error: message,
        duration_ms: Date.now() - started,
      });
      throw err;
    }
  } finally {
    finishTenantWork();
  }
}

export async function registerChatEventHandler(opts: RegisterChatEventOptions): Promise<string> {
  const { boss } = opts;
  const workerId = await boss.work<ChatEventJob>(
    CHAT_EVENT_QUEUE,
    { batchSize: 1, pollingIntervalSeconds: 2 },
    async (jobs: Job<ChatEventJob>[]) => {
      for (const job of jobs) {
        await handleOne(job, opts);
      }
    },
  );
  log.queue.worker.registered({
    msg: "chat.event worker registered",
    worker_id: workerId,
  });
  return workerId;
}
