ALTER TABLE "connectors" ADD COLUMN "authority_probe_baseline" jsonb;--> statement-breakpoint
UPDATE "connectors" SET "authority_probe_baseline" = jsonb_build_object('probe_endpoint', "config" -> 'probe_endpoint') WHERE "config" ? 'probe_endpoint';
