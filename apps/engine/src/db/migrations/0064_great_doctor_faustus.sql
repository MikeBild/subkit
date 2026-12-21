ALTER TABLE "task_runs" ADD COLUMN "person_wait_since" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "device_commands_tenant_conversation_idx" ON "device_commands" USING btree ("tenant_id","conversation_id");--> statement-breakpoint
CREATE INDEX "schedule_occurrences_execution_idx" ON "schedule_occurrences" USING btree ("tenant_id","execution_id") WHERE "schedule_occurrences"."execution_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "schedule_occurrences_task_run_idx" ON "schedule_occurrences" USING btree ("tenant_id","task_run_id") WHERE "schedule_occurrences"."task_run_id" IS NOT NULL;--> statement-breakpoint
UPDATE "task_runs" SET "person_wait_since" = "updated_at" WHERE "state" = 'waiting' AND "waiting_reason" IN ('question', 'approval');