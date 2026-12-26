import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { AuditAction, auditAwait, SYSTEM_TENANT_ID } from "../../audit/index.ts";
import {
  type ChannelGateway,
  type ChatAdapterRegistry,
  type ChatEvent,
  type ChatPlatform,
  type ChatSyncResult,
  type EnqueueChatReply,
  ensureChatRegistryHydrated,
  runChatTurnSync,
  slackRoutingKey,
  TELEGRAM_SECRET_HEADER,
} from "../../chat/index.ts";
import { getConfig } from "../../config/loader.ts";
import type { Db } from "../../db/client.ts";
import { trafficClassFromHeader } from "../../stats/index.ts";
import type { AppEnv } from "../openapi.ts";

interface ChatRoutesDeps {
  registry: ChatAdapterRegistry;
  enqueue?: (job: { event: ChatEvent }) => Promise<void>;
  enqueueReply?: EnqueueChatReply;
  systemTenantId?: string;
  runSyncTurn?: (args: {
    db: Db;
    adapter: ChannelGateway;
    event: ChatEvent;
    timeoutMs: number;
    enqueueReply?: EnqueueChatReply;
  }) => Promise<ChatSyncResult>;
}

const ChatAckSchema = z
  .object({ ok: z.literal(true) })
  .passthrough()
  .openapi("ChatAck");
const ChatRefusalSchema = z.object({ error: z.string() }).openapi("ChatRefusal");

const slackInteractionsRoute = createRoute({
  method: "post",
  path: "/v1/chat/slack/interactions",
  tags: ["chat"],
  summary: "Slack interactivity endpoint (buttons, modals, decision cards)",
  description:
    "Configure this URL as the Slack app's Interactivity Request URL. The raw form body (`payload=<json>`) is verified with the Slack signing secret and a five-minute timestamp window before anything is read; replays of the same action are ignored. Decision buttons (`sk_decide:*`) decide in SubKit as the linked SubKit person after a permission check at click time.",
  responses: {
    200: {
      description: "Acknowledged",
      content: { "application/json": { schema: ChatAckSchema } },
    },
    401: {
      description: "Signature missing, invalid or outside the timestamp window",
      content: { "application/json": { schema: ChatRefusalSchema } },
    },
    503: {
      description: "No Slack adapter is registered",
      content: { "application/json": { schema: ChatRefusalSchema } },
    },
  },
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function routingKey(platform: ChatPlatform, req: Request): Promise<string | undefined> {
  if (platform === "telegram") return req.headers.get(TELEGRAM_SECRET_HEADER) ?? undefined;
  if (platform !== "slack") return undefined;
  return slackRoutingKey(await req.clone().text(), req.headers.get("content-type") ?? "");
}

async function slackChallenge(req: Request): Promise<Response | null> {
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) return null;
  const body = await req.clone().text();
  if (body.length > 8192) return null;
  try {
    const maybe = JSON.parse(body);
    return maybe && maybe.type === "url_verification" && typeof maybe.challenge === "string"
      ? json({ challenge: maybe.challenge })
      : null;
  } catch {
    return null;
  }
}

async function ingest(
  platform: ChatPlatform,
  gateway: ChannelGateway | null,
  req: Request,
  deps: ChatRoutesDeps,
  db: Db,
): Promise<Response> {
  if (platform === "slack") {
    const challenge = await slackChallenge(req);
    if (challenge) return challenge;
  }
  if (!gateway?.ingest) return json({ error: "adapter_not_registered" }, 503);
  const traffic_class = trafficClassFromHeader(
    req.headers.get("x-subkit-traffic-class") ?? undefined,
  );
  let syncReply: Response | null = null;
  const enqueue = async (event: ChatEvent) => {
    if (
      platform === "google_chat" &&
      (event.kind === "mention" || event.kind === "slash_command")
    ) {
      const runSync = deps.runSyncTurn ?? runChatTurnSync;
      const timeoutMs = getConfig().platform.googlechat.sync_turn_timeout_ms;
      const sync = await runSync({
        db,
        adapter: gateway,
        event,
        timeoutMs,
        ...(deps.enqueueReply ? { enqueueReply: deps.enqueueReply } : {}),
      });
      if (sync.deliver === "sync") {
        syncReply = json({ text: sync.text });
        return;
      }
      if (sync.deliver === "acked") {
        syncReply = json({ ok: true });
        return;
      }
    }
    await deps.enqueue?.({ event });
  };
  const response = await gateway.ingest(req, { enqueue, traffic_class });
  if (response.status === 401) {
    await auditAwait(
      {
        tenant_id: deps.systemTenantId ?? SYSTEM_TENANT_ID,
        actor_type: "system",
        action: AuditAction.CHAT_MESSAGE_DENIED,
        resource_type: "chat_message",
        result: "denied",
        metadata: { platform },
      },
      db,
    );
    return json({ error: "bad_signature" }, 401);
  }
  if (syncReply) return syncReply;
  if (!response.ok) return response;
  const text = await response.text();
  return text.length > 0
    ? new Response(text, { status: response.status, headers: response.headers })
    : json({ ok: true });
}

export function registerChatRoutes(app: OpenAPIHono<AppEnv>, deps: ChatRoutesDeps): void {
  const handler =
    (platform: ChatPlatform) => async (c: { req: { raw: Request }; get: (k: "db") => Db }) => {
      const key = await routingKey(platform, c.req.raw);
      let gateway = deps.registry.findInbound(platform, key);
      if (!gateway) {
        await ensureChatRegistryHydrated(c.get("db"), deps.registry, { force: true });
        gateway = deps.registry.findInbound(platform, key);
      }
      return ingest(platform, gateway, c.req.raw, deps, c.get("db"));
    };

  app.post("/v1/chat/slack/events", handler("slack"));
  app.openapi(slackInteractionsRoute, handler("slack") as never);
  app.post("/v1/chat/slack/slash", handler("slack"));
  app.post("/v1/chat/teams/messages", handler("teams"));
  app.post("/v1/chat/google/events", handler("google_chat"));
  app.post("/v1/chat/telegram/events", handler("telegram"));
}
