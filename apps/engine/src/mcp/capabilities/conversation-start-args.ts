import { z } from "zod";

export const StartArgs = z.object({
  connector_id: z.string().optional(),
  workflow_id: z.string().optional(),
  message: z.string(),
  correlation_key: z
    .string()
    .optional()
    .describe(
      "A stable key for this piece of work, for example your own chat or thread id plus its subject. Pass the same key on every later start for the same work: subkit then continues that conversation instead of opening a new one. Use a different key for separate work.",
    ),
  intake_item_ids: z.array(z.string().uuid()).min(1).max(100).optional(),
  model: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Optional chat model for this conversation: one of access.chat_models from ai_connection_status. It runs first; the other chat models stay fallbacks.",
    ),
});
