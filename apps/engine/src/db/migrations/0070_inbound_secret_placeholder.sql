ALTER TABLE "webhooks_inbound" ADD COLUMN "secret_placeholder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Until now no surface could replace the random secret of a hook that a workflow trigger created.
-- Mark a hook only when its creation entry says so and nothing shows that a delivery was accepted.
UPDATE "webhooks_inbound" AS "hook"
SET "secret_placeholder" = true
WHERE "hook"."origin" = 'trigger'
  AND EXISTS (
    SELECT 1 FROM "audit_log" AS "bound"
    WHERE "bound"."tenant_id" = "hook"."tenant_id"
      AND "bound"."action" = 'webhook.trigger.bound'
      AND "bound"."resource_id" = "hook"."id"::text
      AND "bound"."metadata" @> '{"kind": "create", "placeholder_secret": true}'::jsonb
  )
  AND NOT EXISTS (
    SELECT 1 FROM "audit_log" AS "fired"
    WHERE "fired"."tenant_id" = "hook"."tenant_id"
      AND "fired"."action" = 'webhook.trigger.fired'
      AND "fired"."resource_id" = "hook"."id"::text
  )
  AND NOT EXISTS (
    SELECT 1 FROM "webhook_replay_seen" AS "seen"
    WHERE "seen"."tenant_id" = "hook"."tenant_id" AND "seen"."webhook_id" = "hook"."id"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "webhook_held_deliveries" AS "held"
    WHERE "held"."tenant_id" = "hook"."tenant_id" AND "held"."inbound_id" = "hook"."id"
  );
