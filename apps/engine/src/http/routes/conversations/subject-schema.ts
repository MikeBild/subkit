import { z } from "@hono/zod-openapi";

export const ConversationSubjectFields = {
  task_id: z.string().nullable().optional(),
  focus_execution_id: z.string().nullable().optional(),
  correlation_key: z.string().nullable().optional(),
};

export const CorrelationKeyField = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^\P{Cc}*$/u, "correlation_key must not contain control characters")
  .optional()
  .describe(
    "A stable key for this piece of work. When one of your conversations already holds it, nothing is created and the reply is 409 conversation_exists with its conversation_id: send the message to POST /v1/conversations/{id}/messages instead. A key held for another workflow or connector returns 409 correlation_key_conflict. Abandoning a conversation frees its key.",
  );
