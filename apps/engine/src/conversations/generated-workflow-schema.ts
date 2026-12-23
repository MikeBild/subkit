import { z } from "zod";
import {
  AUTHORING_MAX_STEPS,
  ResponseFilterSchema,
  SLUG_MAX_LENGTH,
  SLUG_PATTERN,
  TriggerSchema,
  WorkflowDefSchema,
  WorkflowRuntimeSchema,
} from "../workflows/index.ts";

const tokenCapGuidance =
  "Use a positive integer for a per-run LLM token cap. Omit the field when the workflow has no such cap.";

const generatedStep = z
  .record(z.string(), z.unknown())
  .refine(
    (step) =>
      step.kind !== "branch" ||
      !["method", "path", "url", "connector_id"].some(
        (key) => typeof step[key] === "string" && step[key] !== "",
      ),
    "Fetch data in a separate request step. Give the branch its own id and use its condition to read the request result.",
  );

export const GeneratedWorkflowSchema = z.object({
  name: z.string().min(1).max(200),
  slug: z.string().min(1).max(SLUG_MAX_LENGTH).regex(SLUG_PATTERN),
  description: z.string().max(2000).optional(),
  empty_result_ok: WorkflowDefSchema.shape.empty_result_ok,
  product_id: WorkflowDefSchema.shape.product_id,
  required_caller_kind: WorkflowDefSchema.shape.required_caller_kind,
  execution_privacy: WorkflowDefSchema.shape.execution_privacy.describe(
    "Preserve sensitive on existing workflows. Use sensitive for confidential data or when requested. Its preview shows metadata only. Omit this field for a new workflow that processes only public data and needs to show its result.",
  ),
  input_schema: z.record(z.string(), z.unknown()).optional(),
  output_schema: z.record(z.string(), z.unknown()).optional(),
  validation_expression: z.string().min(1).optional(),
  validation_function: z.string().min(1).optional(),
  output_transform: z.string().optional(),
  output_transform_function: z.string().min(1).optional(),
  response_filters: z.array(ResponseFilterSchema).optional(),
  timeout_ms: z.number().int().positive().optional(),
  max_llm_tokens_per_run: z
    .number()
    .int()
    .positive(tokenCapGuidance)
    .optional()
    .describe(tokenCapGuidance),
  runtime: WorkflowRuntimeSchema.optional(),
  trigger: TriggerSchema.optional(),
  steps: z.array(generatedStep).min(1).max(AUTHORING_MAX_STEPS),
});

export type GeneratedWorkflow = z.infer<typeof GeneratedWorkflowSchema>;
