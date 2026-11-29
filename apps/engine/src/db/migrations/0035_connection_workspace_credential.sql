ALTER TABLE llm_connections
  DROP CONSTRAINT IF EXISTS llm_connections_secret_owner_check;

ALTER TABLE llm_connections
  ADD CONSTRAINT llm_connections_secret_owner_check CHECK (
    (secret_name IS NULL AND secret_version IS NULL) OR
    (secret_name IS NOT NULL AND secret_version IS NOT NULL AND (
      secret_name = 'tenants.' || tenant_id::text || '.settings.llm.connections.' || id::text || '.api_key'
      OR secret_name = 'tenants.' || tenant_id::text || '.settings.llm.api_key'
    ))
  );
--> statement-breakpoint
CREATE FUNCTION subkit.hosted_meter_llm_connections() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD.name::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD.kind::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD.base_url::text,'UTF8')),0)::bigint);v_count:=v_count-(1); END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW.name::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW.kind::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW.base_url::text,'UTF8')),0)::bigint);v_count:=v_count+(1); END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'llm_connections',v_bytes,v_count); END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_llm_connections AFTER INSERT OR DELETE OR UPDATE ON subkit.llm_connections FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_llm_connections();
--> statement-breakpoint
CREATE FUNCTION subkit.hosted_meter_llm_role_routes() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD.role::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD.model::text,'UTF8')),0)::bigint);v_count:=v_count-(1); END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW.role::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW.model::text,'UTF8')),0)::bigint);v_count:=v_count+(1); END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'llm_role_routes',v_bytes,v_count); END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_llm_role_routes AFTER INSERT OR DELETE OR UPDATE ON subkit.llm_role_routes FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_llm_role_routes();
--> statement-breakpoint
CREATE FUNCTION subkit.hosted_meter_telegram_bots() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD.bot_id::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD.username::text,'UTF8')),0)::bigint);v_count:=v_count-(1); END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW.bot_id::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW.username::text,'UTF8')),0)::bigint);v_count:=v_count+(1); END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'telegram_bots',v_bytes,v_count); END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_telegram_bots AFTER INSERT OR DELETE OR UPDATE ON subkit.telegram_bots FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_telegram_bots();
