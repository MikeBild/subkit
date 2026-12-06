import type { CardSettledListener } from "../conversations/public/elicitation.ts";
import { errorFields, logger } from "../logging/index.ts";
import { messagesOfCard } from "./persistence/card-messages.ts";
import type { ChatAdapterRegistry } from "./registry.ts";
import type { ChatPlatform } from "./types.ts";

const PLATFORMS: ReadonlySet<string> = new Set<ChatPlatform>([
  "slack",
  "teams",
  "google_chat",
  "telegram",
]);
const isPlatform = (value: string): value is ChatPlatform => PLATFORMS.has(value);

export function syncCardMessages(registry: ChatAdapterRegistry): CardSettledListener {
  return async (db, tenant_id, card) => {
    const messages = await messagesOfCard(db, { tenant_id: tenant_id, card_id: card.id });
    for (const message of messages) {
      if (!isPlatform(message.platform)) continue;
      const gateway = registry.get({
        tenant_id: tenant_id,
        platform: message.platform,
        workspace_id: message.workspace_id,
      });
      if (!gateway?.refreshCard) continue;
      await gateway
        .refreshCard(message.thread_id, message.message_id, card)
        .catch((error: unknown) =>
          logger.warn({
            module: "chat",
            action: "card_sync.failed",
            msg: "a channel message of a settled card could not be updated",
            card_id: card.id,
            platform: message.platform,
            ...errorFields(error),
          }),
        );
    }
  };
}
