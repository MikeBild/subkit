CREATE TABLE "external_approval_policies" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"legacy_before" timestamp with time zone,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"adopted" uuid[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "external_approval_policies" ADD CONSTRAINT "external_approval_policies_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_approval_policies" ADD CONSTRAINT "external_approval_policy_size" CHECK (jsonb_typeof(rules)='array' AND jsonb_array_length(rules)<=4096 AND cardinality(adopted)<=65536);
--> statement-breakpoint
CREATE POLICY "tenant_row_scope" ON "subkit"."external_approval_policies" USING (current_setting('subkit.rls_scope', true) = 'system' OR "tenant_id" = nullif(current_setting('subkit.tenant_id', true), '')::uuid) WITH CHECK (current_setting('subkit.rls_scope', true) = 'system' OR "tenant_id" = nullif(current_setting('subkit.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "subkit"."external_approval_policies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subkit"."external_approval_policies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subkit"."user_setup_preferences" ALTER COLUMN "ask_before_writing" DROP DEFAULT, ALTER COLUMN "ask_before_writing" DROP NOT NULL;
--> statement-breakpoint
UPDATE "subkit"."user_setup_preferences" p SET ask_before_writing=NULL WHERE NOT p.ask_before_writing AND NOT EXISTS (
  SELECT 1 FROM "subkit"."audit_log" a WHERE a.tenant_id=p.tenant_id AND a.actor_id=p.user_id AND a.action='user.setup_updated' AND a.metadata->'fields' ? 'ask_before_writing'
);
