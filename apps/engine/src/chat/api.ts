import { z } from "@hono/zod-openapi";
import { INBOUND_CHAT_PLATFORMS } from "./types.ts";

export const ChatPlatformZodEnum = z.enum(INBOUND_CHAT_PLATFORMS).openapi("ChatPlatform");

export const ManualChatPlatform = ChatPlatformZodEnum.exclude(["telegram"]).openapi(
  "ManualChatPlatform",
);

export function chatWorkspaceAad(tenant_id: string, workspace_row_id: string): string {
  return `chat-workspace:${tenant_id}:${workspace_row_id}`;
}

const ChatPlatformSchema = ChatPlatformZodEnum;

const ChatInteractionActionSchema = z
  .object({
    action_id: z.string().min(1),
    value: z.string().optional(),
    form_values: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

const ChatFileSchema = z.object({
  name: z.string(),
  mime_type: z.string().optional(),
  size: z.number().int().nonnegative().optional(),
  url: z.string().optional(),
  fetch_metadata: z.record(z.string(), z.string()).optional(),
});

const ChatEventSchema = z
  .object({
    platform: ChatPlatformSchema,
    workspace_id: z.string().min(1),
    channel_id: z.string().min(1),
    thread_id: z.string().optional(),
    space_display_name: z.string().optional(),
    user_id: z.string(),
    kind: z.enum(["mention", "slash_command", "interaction", "system"]),
    message_id: z.string().optional(),
    text: z.string().optional(),
    attachments: z.array(ChatFileSchema).max(20).optional(),
    interaction: ChatInteractionActionSchema.optional(),
    system_event: z.string().optional(),
    is_direct_message: z.boolean().optional(),
    event_key: z.string().optional(),
    traffic_class: z.enum(["organic", "synthetic", "internal"]).optional(),
    raw: z.unknown(),
  })
  .passthrough();

export const ChatEventJobSchema = z.object({ event: ChatEventSchema });
