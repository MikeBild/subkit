CREATE TABLE "chat_card_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"ref" text NOT NULL,
	"thread_id" text NOT NULL,
	"message_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_card_messages_ref_check" CHECK ("chat_card_messages"."ref" ~ '^[A-Za-z0-9_-]{1,12}$'),
	CONSTRAINT "chat_card_messages_thread_length_check" CHECK (length("chat_card_messages"."thread_id") <= 512),
	CONSTRAINT "chat_card_messages_message_length_check" CHECK (length("chat_card_messages"."message_id") <= 256)
);
--> statement-breakpoint
CREATE TABLE "chat_sdk_state" (
	"tenant_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_sdk_state_tenant_id_scope_key_pk" PRIMARY KEY("tenant_id","scope","key"),
	CONSTRAINT "chat_sdk_state_scope_length_check" CHECK (length("chat_sdk_state"."scope") <= 80),
	CONSTRAINT "chat_sdk_state_key_length_check" CHECK (length("chat_sdk_state"."key") <= 512),
	CONSTRAINT "chat_sdk_state_value_size_check" CHECK (octet_length("chat_sdk_state"."value"::text) <= 262144)
);
--> statement-breakpoint
ALTER TABLE "chat_card_messages" ADD CONSTRAINT "chat_card_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_card_messages" ADD CONSTRAINT "chat_card_messages_card_id_chat_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "subkit"."chat_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_card_messages" ADD CONSTRAINT "chat_card_messages_workspace_id_chat_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "subkit"."chat_workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sdk_state" ADD CONSTRAINT "chat_sdk_state_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_card_messages_ref_uidx" ON "chat_card_messages" USING btree ("tenant_id","workspace_id","ref");--> statement-breakpoint
CREATE INDEX "chat_card_messages_card_idx" ON "chat_card_messages" USING btree ("tenant_id","card_id");--> statement-breakpoint
CREATE INDEX "chat_sdk_state_expiry_idx" ON "chat_sdk_state" USING btree ("expires_at");