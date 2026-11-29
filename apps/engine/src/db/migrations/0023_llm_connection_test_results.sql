ALTER TABLE "llm_connections" ADD COLUMN "last_test_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "llm_connections" ADD COLUMN "last_test_result" jsonb;