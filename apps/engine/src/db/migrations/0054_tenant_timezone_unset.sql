ALTER TABLE "tenants" ALTER COLUMN "timezone" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "tenants" ALTER COLUMN "timezone" DROP NOT NULL;