import type { EncryptedPayload } from "../../crypto/index.ts";
import type { webhooksInbound } from "../../db/schema/index.ts";
import { signingSecretMissing } from "./core/signing-secret.ts";

export type InboundVerifierName = "standard" | "github" | "stripe" | "hmac";

export type InboundOrigin = "crud" | "trigger";

export interface InboundRow {
  id: string;
  tenant_id: string;
  slug: string;
  workflow_id: string;
  verifier: InboundVerifierName;
  active: boolean;
  origin: InboundOrigin;
  secret_missing: boolean;
  created_at: Date;
  updated_at: Date;
}

export function inboundSecretAad(tenant_id: string, id: string): string {
  return `webhook-inbound:${tenant_id}:${id}`;
}

export function secretColumns(payload: EncryptedPayload) {
  return {
    secret_ciphertext: Buffer.from(payload.ciphertext),
    secret_iv: Buffer.from(payload.iv),
    secret_auth_tag: Buffer.from(payload.auth_tag),
  };
}

export function serialize(row: typeof webhooksInbound.$inferSelect): InboundRow {
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    slug: row.slug,
    workflow_id: row.workflow_id,
    verifier: row.verifier as InboundVerifierName,
    active: row.active,
    origin: (row.origin as InboundOrigin | undefined) ?? "crud",
    secret_missing: signingSecretMissing(row),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
