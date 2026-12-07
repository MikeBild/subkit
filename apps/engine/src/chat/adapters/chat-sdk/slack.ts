import { SlackAdapter } from "@chat-adapter/slack";
import type { Db } from "../../../db/index.ts";
import { isSlackDecisionAction } from "../../decisions/action.ts";
import { handleSlackDecisionInteraction } from "../../decisions/handle.ts";
import type { ChannelTarget } from "../../gateway.ts";
import { ChatSdkGateway, type GatewayBinding, type PlatformCodec } from "./gateway.ts";
import { chatSdkLogger } from "./logger.ts";
import { PgChatState } from "./state.ts";

export interface SlackGatewayOptions {
  readonly db: Db;
  readonly binding: GatewayBinding;
  readonly signingSecret: string;
  readonly botToken: string;
  readonly workspace_id: string | null;
  readonly apiUrl?: string | undefined;
  readonly retries?: number | undefined;
  readonly cockpitLink?: (conversation_id: string) => string | undefined;
}

function field(raw: unknown, ...path: string[]): string | undefined {
  let value: unknown = raw;
  for (const key of path) {
    if (!value || typeof value !== "object" || !(key in value)) return undefined;
    value = Reflect.get(value, key);
  }
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function slackTeamOf(raw: unknown): string | undefined {
  return (
    field(raw, "team_id") ??
    field(raw, "team", "id") ??
    field(raw, "user", "team_id") ??
    field(raw, "view", "team_id") ??
    field(raw, "event", "team")
  );
}

export function slackRoutingKey(body: string, contentType: string): string | undefined {
  try {
    if (contentType.includes("application/json")) return slackTeamOf(JSON.parse(body));
    const form = new URLSearchParams(body);
    const payload = form.get("payload");
    return payload ? slackTeamOf(JSON.parse(payload)) : (form.get("team_id") ?? undefined);
  } catch {
    return undefined;
  }
}

function slackCodec(adapter: SlackAdapter, opts: SlackGatewayOptions): PlatformCodec {
  const codec: PlatformCodec = {
    platform: "slack",
    channel: "slack",
    reactions: { received: "eyes", done: "check", failed: "x" },
    address(threadId, raw) {
      const workspace_id = slackTeamOf(raw) ?? opts.workspace_id;
      if (!workspace_id || !threadId) return null;
      const { channel, threadTs } = adapter.decodeThreadId(threadId);
      return {
        workspace_id,
        channel_id: channel,
        thread_id: threadTs || undefined,
        is_direct_message: channel.startsWith("D"),
      };
    },
    threadId(target: ChannelTarget) {
      return adapter.encodeThreadId({
        channel: target.channel_id,
        threadTs: target.thread_id ?? "",
      });
    },
    eventKey(kind, id) {
      return kind === "slash" ? `slash:${id}` : id;
    },
    async decide(event, address) {
      if (!isSlackDecisionAction(event.actionId)) return false;
      await handleSlackDecisionInteraction(
        {
          platform: "slack",
          ...address,
          user_id: event.user.userId,
          kind: "interaction",
          interaction: {
            action_id: event.actionId,
            ...(event.value ? { value: event.value } : {}),
          },
          raw: event.raw,
        },
        {
          db: opts.db,
          client: {
            update: async ({ channel, ts, text, card }) => {
              await adapter.editMessage(
                codec.threadId({
                  ...opts.binding,
                  workspace_id: address.workspace_id,
                  channel_id: channel,
                }),
                ts,
                {
                  card,
                  fallbackText: text,
                },
              );
            },
            ephemeral: async ({ channel, user, text, card }) => {
              await adapter.postEphemeral(
                codec.threadId({
                  ...opts.binding,
                  workspace_id: address.workspace_id,
                  channel_id: channel,
                }),
                user,
                { card, fallbackText: text },
              );
            },
          },
        },
      );
      return true;
    },
  };
  return codec;
}

export function createSlackGateway(opts: SlackGatewayOptions): ChatSdkGateway {
  const adapter = new SlackAdapter({
    signingSecret: opts.signingSecret,
    botToken: opts.botToken,
    logger: chatSdkLogger("slack"),
    ...(opts.apiUrl ? { apiUrl: opts.apiUrl } : {}),
    ...(opts.retries !== undefined
      ? { webClientOptions: { retryConfig: { retries: opts.retries } } }
      : {}),
  });
  return new ChatSdkGateway({
    db: opts.db,
    adapter,
    codec: slackCodec(adapter, opts),
    state: new PgChatState(opts.db, {
      tenant_id: opts.binding.tenant_id,
      scope: opts.binding.workspace_row_id ?? "slack:unbound",
    }),
    binding: opts.binding,
    userName: "subkit",
    ...(opts.cockpitLink ? { cockpitLink: opts.cockpitLink } : {}),
  });
}
