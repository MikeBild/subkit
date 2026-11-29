import { z } from "zod";

export const VAULT_OVERVIEW_SOURCES = [
  "vault",
  "connector",
  "template_client",
  "ai_connection",
  "ai_setting",
  "chat_workspace",
  "channel_setting",
  "outbound_connection",
  "device",
] as const;

export const VaultOverviewQuery = z.object({
  source: z.enum(VAULT_OVERVIEW_SOURCES).optional(),
  scope: z.enum(["workspace", "person", "instance"]).optional(),
});

export const VaultOverviewEntry = z.object({
  id: z.string(),
  source: z.enum(VAULT_OVERVIEW_SOURCES),
  name: z.string(),
  kind: z.string(),
  scope: z.enum(["workspace", "person", "instance"]),
  owner_user_id: z.uuid().nullable(),
  environment: z.enum(["dev", "prod"]).nullable(),
  last_used_at: z.iso.datetime().nullable(),
  expires_at: z.iso.datetime().nullable(),
  auto_renew: z.boolean().nullable(),
  last_refreshed_at: z.iso.datetime().nullable(),
  refresh_failed_at: z.iso.datetime().nullable(),
  manage_path: z.string(),
});

export type VaultOverviewEntry = z.infer<typeof VaultOverviewEntry>;
export type VaultOverviewFilter = z.infer<typeof VaultOverviewQuery>;
