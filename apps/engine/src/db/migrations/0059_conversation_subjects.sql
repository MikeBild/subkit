ALTER TABLE "conversations" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "focus_execution_id" uuid;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "correlation_key" text;--> statement-breakpoint
CREATE INDEX "conversations_owner_workflow_idx" ON "conversations" USING btree ("tenant_id","owner_id","target_workflow_id","status");--> statement-breakpoint
CREATE INDEX "conversations_owner_task_idx" ON "conversations" USING btree ("tenant_id","owner_id","task_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_owner_correlation_key" ON "conversations" USING btree ("tenant_id","owner_id","correlation_key") WHERE "conversations"."correlation_key" IS NOT NULL AND "conversations"."status" <> 'abandoned';--> statement-breakpoint
UPDATE "conversations"
SET "task_id" = ("draft" -> 'session' -> 'task_run' ->> 'task_id')::uuid
WHERE "task_id" IS NULL
  AND jsonb_typeof("draft" -> 'session' -> 'task_run') = 'object'
  AND ("draft" -> 'session' -> 'task_run' ->> 'task_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
