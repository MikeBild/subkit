ALTER TABLE "connectors" ADD COLUMN "circuit_open_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "connectors" ADD COLUMN "circuit_pause_ms" integer;--> statement-breakpoint
ALTER TABLE "connectors" ADD COLUMN "circuit_probe_until" timestamp with time zone;--> statement-breakpoint
UPDATE "connectors" SET "circuit_open_until" = "circuit_opened_at" + make_interval(secs => "circuit_reset_ms" / 1000.0), "circuit_pause_ms" = "circuit_reset_ms" WHERE "circuit_state" = 'open' AND "circuit_opened_at" IS NOT NULL;