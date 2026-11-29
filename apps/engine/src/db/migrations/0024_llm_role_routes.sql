CREATE UNIQUE INDEX "llm_connections_tenant_id_uq" ON "llm_connections" USING btree ("tenant_id","id");
--> statement-breakpoint
CREATE TABLE "llm_role_routes" (
	"tenant_id" uuid NOT NULL,
	"role" text NOT NULL,
	"position" integer NOT NULL,
	"connection_id" uuid NOT NULL,
	"model" text NOT NULL,
	CONSTRAINT "llm_role_routes_tenant_id_role_position_pk" PRIMARY KEY("tenant_id","role","position"),
	CONSTRAINT "llm_role_routes_role_check" CHECK ("llm_role_routes"."role" IN ('chat', 'authoring', 'judge', 'background', 'summarize', 'embeddings', 'transcription')),
	CONSTRAINT "llm_role_routes_position_check" CHECK ("llm_role_routes"."position" BETWEEN 0 AND 2),
	CONSTRAINT "llm_role_routes_model_check" CHECK (length(trim("llm_role_routes"."model")) BETWEEN 1 AND 200)
);
--> statement-breakpoint
ALTER TABLE "llm_role_routes" ADD CONSTRAINT "llm_role_routes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_role_routes" ADD CONSTRAINT "llm_role_routes_connection_fk" FOREIGN KEY ("tenant_id","connection_id") REFERENCES "subkit"."llm_connections"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "llm_role_routes_target_uq" ON "llm_role_routes" USING btree ("tenant_id","role","connection_id","model");--> statement-breakpoint
CREATE POLICY "tenant_row_scope" ON "subkit"."llm_role_routes" USING (current_setting('subkit.rls_scope', true) = 'system' OR "tenant_id" = nullif(current_setting('subkit.tenant_id', true), '')::uuid) WITH CHECK (current_setting('subkit.rls_scope', true) = 'system' OR "tenant_id" = nullif(current_setting('subkit.tenant_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "subkit"."llm_role_routes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "subkit"."llm_role_routes" FORCE ROW LEVEL SECURITY;
