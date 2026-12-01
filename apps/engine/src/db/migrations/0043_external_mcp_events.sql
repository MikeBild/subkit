CREATE TABLE "external_mcp_event_bindings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"event_name" text NOT NULL,
	"arguments" jsonb NOT NULL,
	"cursor" text,
	"next_poll_at" timestamp with time zone,
	"poll_interval_ms" integer DEFAULT 30000 NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"actor_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"active" text DEFAULT 'true' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_mcp_event_bindings_name_check" CHECK (char_length("external_mcp_event_bindings"."event_name") <= 200),
	CONSTRAINT "external_mcp_event_bindings_arguments_check" CHECK (octet_length("external_mcp_event_bindings"."arguments"::text) <= 65536),
	CONSTRAINT "external_mcp_event_bindings_actor_type_check" CHECK ("external_mcp_event_bindings"."actor_type" IN ('user','system_account'))
);

--> statement-breakpoint
CREATE TABLE "external_mcp_event_seen" (
	"tenant_id" uuid NOT NULL,
	"binding_id" uuid NOT NULL,
	"event_id" text NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_mcp_event_seen_tenant_id_binding_id_event_id_pk" PRIMARY KEY("tenant_id","binding_id","event_id")
);

--> statement-breakpoint
ALTER TABLE "external_mcp_event_bindings" ADD CONSTRAINT "external_mcp_event_bindings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_event_bindings" ADD CONSTRAINT "external_mcp_event_bindings_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "subkit"."connectors"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_event_bindings" ADD CONSTRAINT "external_mcp_event_bindings_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "subkit"."workflows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_event_seen" ADD CONSTRAINT "external_mcp_event_seen_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_event_seen" ADD CONSTRAINT "external_mcp_event_seen_binding_id_external_mcp_event_bindings_id_fk" FOREIGN KEY ("binding_id") REFERENCES "subkit"."external_mcp_event_bindings"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "external_mcp_event_bindings_due_idx" ON "external_mcp_event_bindings" USING btree ("next_poll_at");
--> statement-breakpoint
CREATE INDEX "external_mcp_event_bindings_tenant_idx" ON "external_mcp_event_bindings" USING btree ("tenant_id","connector_id");
--> statement-breakpoint
CREATE INDEX "external_mcp_event_seen_retention_idx" ON "external_mcp_event_seen" USING btree ("seen_at");
--> statement-breakpoint
CREATE FUNCTION subkit.cap_external_mcp_event_seen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM subkit.external_mcp_event_seen WHERE tenant_id=NEW.tenant_id AND binding_id=NEW.binding_id AND event_id IN (
    SELECT event_id FROM subkit.external_mcp_event_seen WHERE tenant_id=NEW.tenant_id AND binding_id=NEW.binding_id ORDER BY seen_at ASC LIMIT GREATEST((SELECT count(*) FROM subkit.external_mcp_event_seen WHERE tenant_id=NEW.tenant_id AND binding_id=NEW.binding_id) - 9999, 0)
  );
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER external_mcp_event_seen_cap BEFORE INSERT ON subkit.external_mcp_event_seen FOR EACH ROW EXECUTE FUNCTION subkit.cap_external_mcp_event_seen();
--> statement-breakpoint
CREATE FUNCTION subkit.hosted_meter_external_mcp_event_bindings() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF; IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD.event_name,'UTF8')),0)+COALESCE(octet_length(convert_to(OLD.arguments::text,'UTF8')),0));v_count:=v_count-1; END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW.event_name,'UTF8')),0)+COALESCE(octet_length(convert_to(NEW.arguments::text,'UTF8')),0));v_count:=v_count+1; END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'external_mcp_event_bindings',v_bytes,v_count); END IF; RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_external_mcp_event_bindings AFTER INSERT OR DELETE OR UPDATE ON subkit.external_mcp_event_bindings FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_external_mcp_event_bindings();
