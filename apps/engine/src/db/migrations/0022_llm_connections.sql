CREATE TABLE "llm_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"base_url" text,
	"secret_name" text,
	"secret_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "llm_connections_secret_owner_check" CHECK (("llm_connections"."secret_name" IS NULL AND "llm_connections"."secret_version" IS NULL) OR
          ("llm_connections"."secret_version" IS NOT NULL AND "llm_connections"."secret_name" IS NOT NULL AND
           "llm_connections"."secret_name" = 'tenants.' || "llm_connections"."tenant_id"::text || '.settings.llm.connections.' || "llm_connections"."id"::text || '.api_key'))
);
--> statement-breakpoint
ALTER TABLE "llm_connections" ADD CONSTRAINT "llm_connections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_connections" ADD CONSTRAINT "llm_connections_secret_fk" FOREIGN KEY ("secret_name","secret_version") REFERENCES "subkit"."runtime_secret_versions"("name","version") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "llm_connections_tenant_name_uq" ON "llm_connections" USING btree ("tenant_id",lower("name"));
--> statement-breakpoint
CREATE POLICY "tenant_row_scope" ON "subkit"."llm_connections" USING (current_setting('subkit.rls_scope', true) = 'system' OR "tenant_id" = nullif(current_setting('subkit.tenant_id', true), '')::uuid) WITH CHECK (current_setting('subkit.rls_scope', true) = 'system' OR "tenant_id" = nullif(current_setting('subkit.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "subkit"."llm_connections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subkit"."llm_connections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION subkit.runtime_secret_owner_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE expected uuid; tenant_origin text; tenant_status text; tenant_deleted timestamptz;
BEGIN
 IF TG_OP='UPDATE' AND (OLD.tenant_id,OLD.name,OLD.version) IS DISTINCT FROM (NEW.tenant_id,NEW.name,NEW.version) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='runtime_secret_owner_immutable'; END IF;
 expected:=subkit.runtime_secret_owner(NEW.name);
 IF NEW.tenant_id IS NOT NULL AND NEW.tenant_id IS DISTINCT FROM expected THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='runtime_secret_owner_invalid'; END IF;
 NEW.tenant_id:=expected;
 IF expected IS NOT NULL THEN
  IF NOT pg_try_advisory_xact_lock(hashtextextended(expected::text,741937)) THEN RAISE EXCEPTION USING ERRCODE='40001',MESSAGE='hosted_quota_concurrent_write'; END IF;
  SELECT origin::text,status::text,deleted_at INTO tenant_origin,tenant_status,tenant_deleted FROM subkit.tenants WHERE id=expected FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='runtime_secret_owner_invalid'; END IF;
  IF (tenant_status<>'active' OR tenant_deleted IS NOT NULL) AND (TG_OP='INSERT' OR (NEW.ciphertext,NEW.iv,NEW.auth_tag,NEW.prepared_by,NEW.pending_bindings) IS DISTINCT FROM (OLD.ciphertext,OLD.iv,OLD.auth_tag,OLD.prepared_by,OLD.pending_bindings)) AND NOT subkit.vault_maintenance_update_allowed(to_jsonb(OLD),to_jsonb(NEW)) THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='runtime_secret_owner_inactive'; END IF;
  IF TG_OP='INSERT' AND tenant_origin='self_service' AND NEW.name LIKE 'tenants.%' AND NEW.name<>'tenants.'||expected::text||'.settings.llm.api_key'
     AND NEW.name !~ '^tenants[.][0-9a-f-]{36}[.]settings[.]llm[.]connections[.][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]api_key$'
  THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_runtime_secret_overlay_forbidden'; END IF;
 END IF;
 RETURN NEW;
END $$;
