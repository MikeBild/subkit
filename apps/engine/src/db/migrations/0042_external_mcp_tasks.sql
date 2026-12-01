CREATE TABLE "external_mcp_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"execution_id" uuid NOT NULL,
	"actor_id" uuid,
	"step_key" text NOT NULL,
	"remote_task_id" text NOT NULL,
	"status" text NOT NULL,
	"input_requests" jsonb,
	"result" jsonb,
	"error" jsonb,
	"poll_interval_ms" integer,
	"next_poll_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

--> statement-breakpoint
ALTER TABLE "external_mcp_tasks" ADD CONSTRAINT "external_mcp_tasks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_tasks" ADD CONSTRAINT "external_mcp_tasks_connector_id_connectors_id_fk" FOREIGN KEY ("connector_id") REFERENCES "subkit"."connectors"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_mcp_tasks" ADD CONSTRAINT "external_mcp_tasks_execution_id_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "subkit"."executions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "external_mcp_tasks_due_idx" ON "external_mcp_tasks" USING btree ("next_poll_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "external_mcp_tasks_execution_step_uidx" ON "external_mcp_tasks" USING btree ("tenant_id","execution_id","step_key");
--> statement-breakpoint
CREATE INDEX "external_mcp_tasks_connector_remote_idx" ON "external_mcp_tasks" USING btree ("tenant_id","connector_id","remote_task_id");
--> statement-breakpoint
CREATE FUNCTION subkit.hosted_meter_external_mcp_tasks() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE v_old uuid; v_new uuid; v_bytes bigint:=0; v_count bigint:=0;
BEGIN
 IF TG_OP<>'INSERT' THEN v_old:=OLD.tenant_id; END IF;
 IF TG_OP<>'DELETE' THEN v_new:=NEW.tenant_id; END IF;
 IF TG_OP='UPDATE' AND v_old IS DISTINCT FROM v_new AND EXISTS(SELECT 1 FROM subkit.tenants WHERE id IN (v_old,v_new) AND origin='self_service') THEN RAISE EXCEPTION USING ERRCODE='P0001',MESSAGE='hosted_tenant_transfer_forbidden'; END IF;
 IF TG_OP<>'INSERT' THEN v_bytes:=v_bytes-(COALESCE(octet_length(convert_to(OLD."step_key"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."remote_task_id"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."status"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."input_requests"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."result"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(OLD."error"::text,'UTF8')),0)::bigint);v_count:=v_count-1; END IF;
 IF TG_OP<>'DELETE' THEN v_bytes:=v_bytes+(COALESCE(octet_length(convert_to(NEW."step_key"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."remote_task_id"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."status"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."input_requests"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."result"::text,'UTF8')),0)::bigint + COALESCE(octet_length(convert_to(NEW."error"::text,'UTF8')),0)::bigint);v_count:=v_count+1; END IF;
 IF v_bytes<>0 OR v_count<>0 THEN PERFORM subkit.hosted_apply_usage(COALESCE(v_new,v_old),'external_mcp_tasks',v_bytes,v_count); END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER hosted_meter_external_mcp_tasks AFTER INSERT OR DELETE OR UPDATE ON subkit.external_mcp_tasks FOR EACH ROW EXECUTE FUNCTION subkit.hosted_meter_external_mcp_tasks();
