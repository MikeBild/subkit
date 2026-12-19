ALTER TABLE "connectors" ADD COLUMN "health_endpoint_key" text;--> statement-breakpoint
UPDATE "connectors" SET "health_state" = 'ok', "health_reason" = NULL, "health_error_code" = NULL, "health_changed_at" = now(), "sunset_at" = NULL, "successor_uri" = NULL WHERE "health_state" = 'needs_update' AND "health_error_code" = 'endpoint_deprecated';
