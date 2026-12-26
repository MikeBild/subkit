import { errorFields, log, logger } from "../logging/index.ts";
import { tryAcquire } from "../notifications/index.ts";
import { instrument, recordChatDelivery } from "../observability/index.ts";
import type { ChannelGateway } from "./gateway.ts";
import { CHAT_RATES, type ChatPlatform } from "./types.ts";

interface SendOptions {
  skipRateLimit?: boolean;
}

export async function sendTracked(
  adapter: ChannelGateway,
  platform: string,
  delivery: Parameters<ChannelGateway["send"]>[0],
  opts: SendOptions = {},
): Promise<{ platform_message_id: string; retry_after_ms?: number }> {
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
      const retry_after_ms = gate.retryAfterMs ?? 60_000;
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
        retry_after_ms,
      });
      return { platform_message_id: "rate_limited", retry_after_ms };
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
