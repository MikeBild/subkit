import { z } from "@hono/zod-openapi";
import { ENVIRONMENT_BLOCK_CODES } from "@shared/approval-choice.ts";

const digest = z.string().regex(/^[a-f0-9]{64}$/);

const WorkflowReviewScheduleSchema = z
  .object({
    cron: z.string().min(1),
    timezone: z.string().min(1),
    input: z.unknown().optional(),
    paused: z.boolean().optional(),
  })
  .strict();
const WorkflowReviewGrantSchema = z
  .object({
    environment: z.enum(["dev", "prod"]),
    valid_from: z.string().datetime({ offset: true }),
    valid_until: z.string().datetime({ offset: true }).nullable().optional(),
    max_runs: z.number().int().min(1).max(10_000).nullable().optional(),
  })
  .strict();
export const PrepareWorkflowReviewSchema = z
  .object({
    elicitation_id: z.string().uuid(),
    activate: z.boolean().default(false),
    grant: WorkflowReviewGrantSchema.nullable().default(null),
    schedule: WorkflowReviewScheduleSchema.nullable().default(null),
  })
  .strict();
export const REVIEW_APPROVAL_SOURCES = ["click", "typed"] as const;
export const REVIEW_CONFIRMATION_SOURCES = ["click", "typed", "rule"] as const;
export type ReviewConfirmationSource = (typeof REVIEW_CONFIRMATION_SOURCES)[number];
export const FinalizeWorkflowReviewSchema = z
  .object({
    expected_snapshot_digest: digest,
    save_only: z.boolean().optional(),
    start_run: z
      .boolean()
      .optional()
      .describe("Start one run with the dry-run input right after the approval."),
    approval_source: z
      .enum(REVIEW_APPROVAL_SOURCES)
      .optional()
      .describe("How the person confirmed: a click on the card or a typed short reply."),
  })
  .strict();

const actions = z.object({
  activate: z.boolean(),
  grant: WorkflowReviewGrantSchema.nullable(),
  schedule: WorkflowReviewScheduleSchema.nullable(),
});
export const WorkflowReviewReceiptSchema = z
  .object({
    receipt_id: z.string().uuid(),
    status: z.enum(["pending", "completed"]),
    snapshot_digest: digest,
    expires_at: z.string().datetime(),
    workflow_name: z.string(),
    workflow_slug: z.string().nullable(),
    reviewed_version_number: z.number().int().nullable(),
    environment: z.enum(["dev", "prod"]).nullable(),
    description: z.string(),
    checks: z.array(z.string()),
    scrape_findings: z.array(z.object({ target_url: z.string(), message: z.string() })).optional(),
    effects: z.array(
      z.object({
        step_id: z.string(),
        connector_name: z.string().nullable(),
        connector_slug: z.string().nullable(),
        effect: z.enum(["read", "write", "unknown"]),
        target: z.string().nullable(),
        details: z.array(z.string()).optional(),
      }),
    ),
    affected_triggers: z.array(
      z.object({
        kind: z.enum(["schedule", "webhook"]),
        name: z.string(),
        cron: z.string().optional(),
        timezone: z.string().optional(),
      }),
    ),
    actions,
    suggested_actions: actions,
    run_input_available: z
      .boolean()
      .describe("True when the dry run left an input the first real run can reuse."),
    environment_blocks: z
      .array(
        z.object({
          environment: z.enum(["dev", "prod"]),
          code: z.enum(ENVIRONMENT_BLOCK_CODES),
          step_id: z.string(),
          connector_name: z.string().nullable(),
        }),
      )
      .describe("Why an environment cannot run this workflow yet, per connector step."),
    public_connectors_to_promote: z
      .array(
        z.object({
          connector_id: z.string().uuid(),
          slug: z.string(),
          display_name: z.string(),
        }),
      )
      .default([])
      .describe("Public connectors that move from test to production when this run is confirmed."),
    approval: z.object({
      required: z.boolean(),
      reason: z.enum(["rule", "confirmed", "read_only", "none"]),
      rule_ids: z.array(z.string()).optional(),
      revision: z.number().int().optional(),
    }),
    result: z
      .object({
        workflow_id: z.string().uuid(),
        authority_id: z.string().uuid().nullable(),
        schedule_id: z.string().uuid().nullable(),
        saved: z.boolean(),
        activated: z.boolean(),
        granted: z.boolean(),
        pair_request_id: z.string().uuid().nullable(),
        approval_source: z
          .enum(REVIEW_CONFIRMATION_SOURCES)
          .nullable()
          .describe("How the final run was confirmed: a click, a typed short reply or a rule."),
        approval_rule: z
          .object({ ids: z.array(z.string()), revision: z.number().int(), name: z.string() })
          .nullable()
          .optional()
          .describe("The workspace rule that confirmed the final run instead of the person."),
        run: z
          .object({
            state: z.enum(["not_requested", "blocked", "queued", "running", "succeeded", "failed"]),
            execution_id: z.string().uuid().nullable(),
            reason: z.string().nullable(),
          })
          .nullable(),
      })
      .nullable(),
  })
  .openapi("WorkflowReviewReceipt");
export type WorkflowReviewReceipt = z.infer<typeof WorkflowReviewReceiptSchema>;
