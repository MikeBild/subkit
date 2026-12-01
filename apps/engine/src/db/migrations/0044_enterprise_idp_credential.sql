ALTER TYPE "credential_mode" ADD VALUE IF NOT EXISTS 'enterprise_idp' BEFORE 'structured';
--> statement-breakpoint
-- Workspace credentials remain unique, while EMA identity material is unique
-- per connector, environment, mode and owning actor.
DROP INDEX IF EXISTS "vault_items_connector_env_mode_key";
--> statement-breakpoint
CREATE UNIQUE INDEX "vault_items_connector_env_mode_owner_key"
  ON "vault_items" ("connector_id", "environment", "mode", COALESCE("owner_user_id", '00000000-0000-0000-0000-000000000000'::uuid));
