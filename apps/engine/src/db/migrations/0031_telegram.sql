ALTER TYPE chat_platform ADD VALUE IF NOT EXISTS 'telegram';
--> statement-breakpoint
CREATE TABLE telegram_bots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bot_id text NOT NULL,
  username text NOT NULL,
  vault_item_id uuid NOT NULL REFERENCES vault_items(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX telegram_bots_tenant_bot_key ON telegram_bots(tenant_id, bot_id);
--> statement-breakpoint
CREATE UNIQUE INDEX telegram_bots_bot_global_key ON telegram_bots(bot_id);
--> statement-breakpoint
CREATE TABLE telegram_pairing_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bot_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_sha256 text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX telegram_pairing_codes_hash_key ON telegram_pairing_codes(code_sha256);
--> statement-breakpoint
CREATE INDEX telegram_pairing_codes_bot_expiry_idx ON telegram_pairing_codes(bot_id, expires_at);
