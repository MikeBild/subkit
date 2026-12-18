ALTER TABLE "tenants" ADD COLUMN "approval_classes" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
UPDATE "tenants" SET "approval_classes" = '{"subkit_changes":"allow"}'::jsonb WHERE "mcp_changes_without_grant" = true;
