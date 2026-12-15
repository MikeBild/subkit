import { z } from "@hono/zod-openapi";

export const ConversationSubjectFields = {
  task_id: z.string().nullable().optional(),
  focus_execution_id: z.string().nullable().optional(),
  correlation_key: z.string().nullable().optional(),
};
