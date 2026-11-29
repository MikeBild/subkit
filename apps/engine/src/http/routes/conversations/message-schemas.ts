import { z } from "@hono/zod-openapi";

export const CitationSchema = z
  .object({
    source_type: z.enum([
      "knowledge_chunk",
      "connector_doc",
      "product_doc",
      "knowledge_source",
      "skill",
    ]),
    id: z.string(),
    source_name: z.string().optional(),
    excerpt: z.string().optional(),
  })
  .openapi("Citation");

export const UIMessageSchema = z
  .object({
    id: z.string(),
    role: z.string(),
    parts: z.array(z.unknown()),
    model: z.string().nullable(),
    created_at: z.string(),
    origin: z.enum(["task_run_continuation"]).optional(),
    citations: z.array(CitationSchema).optional(),
  })
  .openapi("UIMessage");
