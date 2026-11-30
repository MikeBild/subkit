CREATE TABLE "skill_resources" (
	"tenant_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"path" text NOT NULL,
	"media_type" text NOT NULL,
	"content_base64" text NOT NULL,
	CONSTRAINT "skill_resources_skill_id_version_path_pk" PRIMARY KEY("skill_id","version","path")
);
--> statement-breakpoint
CREATE TABLE "skill_revision_bases" (
	"draft_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"target_id" uuid NOT NULL,
	"target_version" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "skill_resources" ADD CONSTRAINT "skill_resources_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_resources" ADD CONSTRAINT "skill_resources_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_revision_bases" ADD CONSTRAINT "skill_revision_bases_draft_id_skills_id_fk" FOREIGN KEY ("draft_id") REFERENCES "skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_revision_bases" ADD CONSTRAINT "skill_revision_bases_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE cascade ON UPDATE no action;
