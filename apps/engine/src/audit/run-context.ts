import type { AuditActorType, AuditEntry } from "./types.ts";

export const AUDIT_RUN_TRIGGERS = [
  "person",
  "system_account",
  "schedule",
  "webhook",
  "approval",
  "engine",
  "unknown",
] as const;

export type AuditRunTrigger = (typeof AUDIT_RUN_TRIGGERS)[number];

export interface AuditRunContext {
  execution_id: string;
  workflow_id: string | null;
  workflow_name: string | null;
  workflow_version_id: string | null;
  workflow_version: number | null;
  trigger: AuditRunTrigger;
  actor_type: AuditActorType;
  actor_id: string | null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function auditEntryExecutionId(
  entry: Pick<AuditEntry, "resource_type" | "resource_id" | "metadata">,
): string | null {
  const raw = entry.resource_type === "execution" ? entry.resource_id : entry.metadata.execution_id;
  return typeof raw === "string" && UUID_PATTERN.test(raw) ? raw.toLowerCase() : null;
}

export function auditRunTrigger(run: {
  actor_type: AuditActorType;
  origin_source: string | null;
  request_source: string | null;
  approved: boolean;
}): AuditRunTrigger {
  const origin = run.origin_source ?? run.request_source;
  if (origin === "scheduler") return "schedule";
  if (origin === "webhook") return "webhook";
  if (run.actor_type === "user") return "person";
  if (run.actor_type === "system_account") return "system_account";
  if (run.approved) return "approval";
  if (run.actor_type === "system") return "engine";
  return "unknown";
}
