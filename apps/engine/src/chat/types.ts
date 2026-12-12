import { INBOUND_CHAT_PLATFORMS } from "@shared/chat-platforms.ts";
import type { CardElement } from "chat";

export { INBOUND_CHAT_PLATFORMS };
export type InboundChatPlatform = (typeof INBOUND_CHAT_PLATFORMS)[number];

export type ChatPlatform = InboundChatPlatform | "sk_cli";

export type OutboundSendResult = { platform_message_id: string } | { skipped: OutboundSkipReason };

export type OutboundSkipReason = "not_actionable";

export type ChatCommand =
  | { verb: "chat"; prompt: string }
  | { verb: "run"; workflow: string; args: Record<string, string> }
  | { verb: "help" }
  | { verb: "new" }
  | { verb: "status" }
  | { verb: "support"; problem: string };

export interface ChatFile {
  name: string;
  mime_type?: string;
  size?: number;
  url?: string;
  fetch_metadata?: Record<string, string>;
}

export interface ChatInteractionAction {
  action_id: string;
  value?: string;
  form_values?: Record<string, unknown>;
}

export interface ChatEvent {
  platform: InboundChatPlatform;
  workspace_id: string;
  channel_id: string;
  thread_id?: string | undefined;
  user_id: string;
  kind: "mention" | "slash_command" | "interaction" | "system";
  message_id?: string;
  text?: string;
  attachments?: ChatFile[];
  interaction?: ChatInteractionAction;
  system_event?: string;
  is_direct_message?: boolean | undefined;
  space_display_name?: string | undefined;
  event_key?: string;
  traffic_class?: "organic" | "synthetic" | "internal";
  raw: unknown;
}

export interface ChatDelivery {
  tenant_id: string;
  workspace_id: string;
  channel_id: string;
  thread_id?: string | undefined;
  user_id?: string;
  kind: "message" | "ephemeral";
  text?: string;
  card?: CardElement;
  notification?: {
    severity: string;
    event_type: string;
    event_payload?: Record<string, unknown> | null;
  };
}

export const PLATFORM_HAS_GLOBAL_USER_IDS: Record<ChatPlatform, boolean> = {
  slack: false,
  teams: false,
  google_chat: true,
  telegram: false,
  sk_cli: false,
};

export const CHAT_RATES: Record<ChatPlatform, { per_minute: number; burst: number }> = {
  slack: { per_minute: 60, burst: 20 },
  teams: { per_minute: 30, burst: 10 },
  google_chat: { per_minute: 60, burst: 20 },
  telegram: { per_minute: 30, burst: 1 },
  sk_cli: { per_minute: 0, burst: 0 },
};
