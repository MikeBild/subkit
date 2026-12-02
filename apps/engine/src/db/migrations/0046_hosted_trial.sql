CREATE TABLE "hosted_trial_entitlements" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"owner_identity_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"first_result_at" timestamp with time zone,
	"message_limit" integer DEFAULT 3 NOT NULL,
	"messages_used" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hosted_trial_entitlements_message_limit_check" CHECK ("hosted_trial_entitlements"."message_limit" > 0),
	CONSTRAINT "hosted_trial_entitlements_messages_used_check" CHECK ("hosted_trial_entitlements"."messages_used" >= 0 AND "hosted_trial_entitlements"."messages_used" <= "hosted_trial_entitlements"."message_limit"),
	CONSTRAINT "hosted_trial_entitlements_window_check" CHECK ("hosted_trial_entitlements"."starts_at" < "hosted_trial_entitlements"."expires_at")
);
--> statement-breakpoint
CREATE TABLE "hosted_trial_operator_budgets" (
	"bucket" text PRIMARY KEY NOT NULL,
	"reserved_eur" numeric(12, 6) DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hosted_trial_operator_budgets_amount_check" CHECK ("hosted_trial_operator_budgets"."reserved_eur" >= 0)
);
--> statement-breakpoint
CREATE TABLE "hosted_trial_turn_reservations" (
	"tenant_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"reserved_eur" numeric(12, 6) NOT NULL,
	"consumes_message" integer DEFAULT 0 NOT NULL,
	"state" text NOT NULL,
	"lease_until" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hosted_trial_turn_reservations_pk" PRIMARY KEY("tenant_id","idempotency_key"),
	CONSTRAINT "hosted_trial_turn_reservations_amount_check" CHECK ("hosted_trial_turn_reservations"."reserved_eur" > 0),
	CONSTRAINT "hosted_trial_turn_reservations_state_check" CHECK ("hosted_trial_turn_reservations"."state" IN ('reserved', 'committed', 'refunded'))
);
--> statement-breakpoint
ALTER TABLE "hosted_trial_entitlements" ADD CONSTRAINT "hosted_trial_entitlements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hosted_trial_turn_reservations" ADD CONSTRAINT "hosted_trial_turn_reservations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "subkit"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hosted_trial_entitlements_owner_identity_key" ON "hosted_trial_entitlements" USING btree ("owner_identity_id");