import { z } from "zod";

const ChatVerdictSchema = z.object({
  verdict: z.enum(["pass", "fail"]),
  confidence: z.number().min(0).max(1),
  reason: z.string(),
  hint: z.string().optional(),
  checks: z
    .object({
      ids_grounded: z.boolean(),
      runtime_values_consistent: z.boolean(),
      no_placeholder_markers: z.boolean(),
      counts_consistent: z.boolean(),
      tool_counts_match: z.boolean(),
      no_success_after_failure: z.boolean(),
      processed_ids_in_results: z.boolean(),
      permitted_next_action_taken: z.boolean(),
      creation_trial_delivered: z.boolean(),
    })
    .partial()
    .default({}),
});

export const chatRubric = {
  kind: "chat" as const,
  schema: ChatVerdictSchema,
  prompt: "",
};
