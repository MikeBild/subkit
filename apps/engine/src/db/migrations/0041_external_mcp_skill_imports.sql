CREATE TABLE "external_mcp_skill_imports" (
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"skill_uri" text NOT NULL,
	"package_digest" text NOT NULL,
	"skill_id" uuid NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_mcp_skill_imports_tenant_id_connector_id_skill_uri_pk" PRIMARY KEY("tenant_id","connector_id","skill_uri")
);

--> statement-breakpoint
ALTER TABLE "external_mcp_skill_imports" ADD CONSTRAINT "external_mcp_skill_imports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_skill_imports" ADD CONSTRAINT "external_mcp_skill_imports_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "subkit"."skills"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- Resource payloads are billable tenant content. Revision bases and import origins
-- are relation/index rows only, so they remain unmetered but are tenant-erased.
CREATE FUNCTION subkit.hosted_meter_skill_resources() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD."path"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."media_type"::text,'UTF8')),0)::bigint + COALESCE(octet_length(decode(OLD."content_base64",'base64')),0)::bigint);v_count:=v_count-1; END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW."path"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."media_type"::text,'UTF8')),0)::bigint + COALESCE(octet_length(decode(NEW."content_base64",'base64')),0)::bigint);v_count:=v_count+1; END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'skill_resources',v_bytes,v_count); END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_skill_resources AFTER INSERT OR DELETE OR UPDATE ON subkit.skill_resources FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_skill_resources();

--> statement-breakpoint
-- Existing content counts toward future admissions, including for an already-full workspace.
WITH existing AS (
  SELECT r.tenant_id, count(*) AS rows,
    sum(octet_length(r.path) + octet_length(r.media_type) + octet_length(decode(r.content_base64, 'base64'))) AS bytes
  FROM subkit.skill_resources r
  GROUP BY r.tenant_id
)
UPDATE subkit.hosted_tenant_usage u
SET logical_bytes = u.logical_bytes + existing.bytes,
    resource_counts = jsonb_set(u.resource_counts, '{skill_resources}', to_jsonb(existing.rows::text)),
    updated_at = clock_timestamp()
FROM existing WHERE u.tenant_id = existing.tenant_id;
