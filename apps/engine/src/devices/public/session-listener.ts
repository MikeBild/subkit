import { onConversationTurnReleased } from "../../conversations/public/lifecycle.ts";
import { endDeviceSessions } from "../session-end.ts";

const SESSION_LISTENER = "device-session";

export function registerDeviceSessionListener(): void {
  onConversationTurnReleased(SESSION_LISTENER, async ({ db, tenant_id, conversation_id }) => {
    await endDeviceSessions(db, tenant_id, { conversation_id });
  });
}
