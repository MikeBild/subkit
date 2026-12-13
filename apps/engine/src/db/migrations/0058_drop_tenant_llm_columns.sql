DO $$
DECLARE v_workspaces text;
BEGIN
 SELECT string_agg(slug, ', ' ORDER BY slug) INTO v_workspaces FROM subkit.tenants WHERE coalesce(llm_primary,'') <> '' OR coalesce(llm_fallback,'') <> '';
 IF v_workspaces IS NOT NULL THEN
  RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE=format('These workspaces still carry a legacy model in tenants.llm_primary or tenants.llm_fallback: %s. SubKit no longer reads these columns. For each workspace, set the model as the workspace chat route under Settings › AI, then set both columns to NULL and upgrade again.', v_workspaces);
 END IF;
END $$;
--> statement-breakpoint
UPDATE subkit.hosted_tenant_usage u
SET logical_bytes = u.logical_bytes - d.delta, updated_at = clock_timestamp()
FROM (
 SELECT t.id, (CASE WHEN t.deleted_at IS NOT NULL AND t.status='pending_deletion' AND t.display_name='Deleted workspace' AND t.slug ~ '^[0-9a-f-]{36}$' AND t.llm_primary IS NULL AND t.llm_fallback IS NULL AND t.egress_guard_mode IS NULL AND t.timezone='UTC' THEN 0::bigint ELSE COALESCE(octet_length(convert_to(t."slug"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(t."display_name"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(t."llm_primary"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(t."llm_fallback"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(t."timezone"::text,'UTF8')),0)::bigint END) - (CASE WHEN t.deleted_at IS NOT NULL AND t.status='pending_deletion' AND t.display_name='Deleted workspace' AND t.slug ~ '^[0-9a-f-]{36}$' AND t.egress_guard_mode IS NULL AND t.timezone='UTC' THEN 0::bigint ELSE COALESCE(octet_length(convert_to(t."slug"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(t."display_name"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(t."timezone"::text,'UTF8')),0)::bigint END) AS delta
 FROM subkit.tenants t
) d
WHERE u.tenant_id = d.id AND d.delta <> 0;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION subkit.hosted_meter_tenants() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP='UPDATE' AND OLD.origin IS DISTINCT FROM NEW.origin THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_origin_immutable'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(CASE WHEN OLD.deleted_at IS NOT NULL AND OLD.status='pending_deletion' AND OLD.display_name='Deleted workspace' AND OLD.slug ~ '^[0-9a-f-]{36}$' AND OLD.egress_guard_mode IS NULL AND OLD.timezone='UTC' THEN 0::bigint ELSE COALESCE(octet_length(convert_to(OLD."slug"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."display_name"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."timezone"::text,'UTF8')),0)::bigint END);v_count:=v_count-(1); END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(CASE WHEN NEW.deleted_at IS NOT NULL AND NEW.status='pending_deletion' AND NEW.display_name='Deleted workspace' AND NEW.slug ~ '^[0-9a-f-]{36}$' AND NEW.egress_guard_mode IS NULL AND NEW.timezone='UTC' THEN 0::bigint ELSE COALESCE(octet_length(convert_to(NEW."slug"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."display_name"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."timezone"::text,'UTF8')),0)::bigint END);v_count:=v_count+(1); END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'tenants',v_bytes,v_count); END IF;
 RETURN NULL;
END $_$;
--> statement-breakpoint
ALTER TABLE "tenants" DROP COLUMN "llm_primary";--> statement-breakpoint
ALTER TABLE "tenants" DROP COLUMN "llm_fallback";