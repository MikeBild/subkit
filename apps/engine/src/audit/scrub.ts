import { scrubSecrets } from "../logging/scrub-secrets.ts";
import { isUuid, storableJson } from "../utils/index.ts";
import type { AuditEntry } from "./types.ts";

const SNAPSHOT_SCRUB = { promptKeys: false } as const;

export function scrubAuditEntry(entry: AuditEntry): AuditEntry {
  const metadata = storableJson(scrubSecrets(entry.metadata ?? {})) as Record<string, unknown>;
  if (typeof entry.metadata?.api_key_id === "string" && isUuid(entry.metadata.api_key_id)) {
    metadata.api_key_id = entry.metadata.api_key_id;
  }
  if (
    typeof entry.metadata?.audit_used_api_key_id === "string" &&
    isUuid(entry.metadata.audit_used_api_key_id)
  ) {
    metadata.audit_used_api_key_id = entry.metadata.audit_used_api_key_id;
  }
  if (entry.metadata?.audit_credential_origin === "cli_oauth_session") {
    metadata.audit_credential_origin = "cli_oauth_session";
  }
  return {
    ...entry,
    resource_id: typeof entry.resource_id === "string" ? storableJson(entry.resource_id) : null,
    user_agent: typeof entry.user_agent === "string" ? storableJson(entry.user_agent) : null,
    before: (entry.before === undefined || entry.before === null
      ? null
      : storableJson(scrubSecrets(entry.before, SNAPSHOT_SCRUB))) as AuditEntry["before"],
    after: (entry.after === undefined || entry.after === null
      ? null
      : storableJson(scrubSecrets(entry.after, SNAPSHOT_SCRUB))) as AuditEntry["after"],
    reason:
      typeof entry.reason === "string"
        ? (storableJson(scrubSecrets(entry.reason)) as string)
        : null,
    metadata,
  };
}
