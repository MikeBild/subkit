import { errorFields, logger } from "../logging/index.ts";
import type { Acknowledgement, ChannelGateway, ChannelTarget } from "./gateway.ts";

export const TYPING_REFRESH_MS = 4_000;

function quietly(gateway: ChannelGateway, action: string, task: Promise<void>): Promise<void> {
  return task.catch((error: unknown) =>
    logger.debug({
      module: "chat",
      action,
      msg: "channel feedback failed; the turn goes on",
      platform: gateway.platform,
      ...errorFields(error),
    }),
  );
}

export function keepTyping(
  gateway: ChannelGateway,
  target: ChannelTarget,
  every_ms = TYPING_REFRESH_MS,
): () => void {
  const typing = gateway.typing?.bind(gateway);
  if (!typing) return () => {};
  const tick = () => void quietly(gateway, "outbound.typing_failed", typing(target));
  tick();
  const timer = setInterval(tick, every_ms);
  return () => clearInterval(timer);
}

export async function acknowledge(
  gateway: ChannelGateway,
  target: ChannelTarget,
  message_id: string | undefined,
  state: Acknowledgement,
): Promise<void> {
  if (!message_id || !gateway.acknowledge) return;
  await quietly(
    gateway,
    "outbound.acknowledge_failed",
    gateway.acknowledge(target, message_id, state),
  );
}
