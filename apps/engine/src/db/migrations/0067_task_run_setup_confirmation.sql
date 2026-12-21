ALTER TABLE "task_runs" ADD COLUMN "result_basis_run_id" uuid;--> statement-breakpoint
ALTER TABLE "task_runs" ADD COLUMN "result_rejected_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "task_runs_tenant_task_fingerprint_confirmed_idx" ON "task_runs" USING btree ("tenant_id","task_id","fingerprint","completed_at" DESC NULLS LAST) WHERE "task_runs"."state" = 'completed' AND "task_runs"."completed_by" IS NOT NULL;--> statement-breakpoint
-- A result a person sent back before this column existed is only on record in the audit trail.
-- Carry the latest such rejection over, so an earlier confirmation of that setup no longer
-- finishes later runs on its own.
UPDATE "task_runs" AS "run"
SET "result_rejected_at" = "rejected"."at"
FROM (
  SELECT "tenant_id", "resource_id", max("ts") AS "at"
  FROM "audit_log"
  WHERE "resource_type" = 'task_run'
    AND "metadata" ->> 'reason_code' = 'result_rejected'
  GROUP BY "tenant_id", "resource_id"
) AS "rejected"
WHERE "run"."tenant_id" = "rejected"."tenant_id"
  AND "run"."id"::text = "rejected"."resource_id";
