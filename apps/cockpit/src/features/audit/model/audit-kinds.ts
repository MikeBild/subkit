import type { components } from "@cli-core/engine-api/openapi";
import { AUDIT_KINDS, type AuditKind, auditKindOf } from "@shared/audit-kind";
import type { Tone } from "@ui/atoms/pill";
import { conversationHref, runHref, taskHref, workflowHref } from "@/app/links";
import type { Translate, TranslationKey } from "@/lib/i18n";
import { auditActionLabel, auditResourceLabel } from "./audit-entries";

type AuditEntry = components["schemas"]["AuditEntry"];

export { AUDIT_KINDS, type AuditKind };

export const AUDIT_KIND_TONE = {
  approval: "info",
  run: "success",
  change: "warning",
  created: "neutral",
  error: "danger",
  access: "neutral",
} as const satisfies Record<AuditKind, Tone>;

export const AUDIT_KIND_DOT = {
  approval: "bg-accent",
  run: "bg-success",
  change: "bg-warning",
  created: "bg-foreground",
  error: "bg-destructive",
  access: "bg-muted-foreground",
} as const satisfies Record<AuditKind, string>;

export const AUDIT_KIND_LABEL = {
  approval: "audit.kind.approval",
  run: "audit.kind.run",
  change: "audit.kind.change",
  created: "audit.kind.created",
  error: "audit.kind.error",
  access: "audit.kind.access",
} as const satisfies Record<AuditKind, TranslationKey>;

const KIND_VERB = {
  approval: "audit.verb.kind.approval",
  run: "audit.verb.kind.run",
  change: "audit.verb.kind.change",
  created: "audit.verb.kind.created",
  error: "audit.verb.kind.error",
  access: "audit.verb.kind.access",
} as const satisfies Record<AuditKind, TranslationKey>;

const VERBS = [
  "created",
  "updated",
  "changed",
  "deleted",
  "completed",
  "finished",
  "revoked",
  "failed",
  "rejected",
  "declined",
  "started",
  "resumed",
  "restored",
  "requested",
  "refreshed",
  "issued",
  "denied",
  "approved",
  "granted",
  "confirmed",
  "removed",
  "added",
  "used",
  "shared",
  "sent",
  "rotated",
  "renamed",
  "received",
  "paused",
  "invoked",
  "exported",
  "imported",
  "cancelled",
  "aborted",
  "archived",
  "installed",
  "invited",
  "registered",
  "published",
  "downloaded",
  "triggered",
  "fired",
  "expired",
  "saved",
  "linked",
  "unlinked",
  "proposed",
  "answered",
  "queued",
  "revealed",
  "read",
  "ingested",
  "analyzed",
  "discovered",
  "activated",
  "disconnected",
  "delivered",
  "logged_in",
  "logged_out",
  "login",
  "logout",
] as const;
type Verb = (typeof VERBS)[number];

function isVerb(value: string): value is Verb {
  return (VERBS as readonly string[]).includes(value);
}

export function entryKind(entry: Pick<AuditEntry, "action" | "result"> & { kind?: string }) {
  const sent = AUDIT_KINDS.find((kind) => kind === entry.kind);
  return sent ?? auditKindOf(entry.action, entry.result);
}

function verbOf(action: string, kind: AuditKind, t: Translate): string {
  const verb = action.slice(action.lastIndexOf(".") + 1);
  if (isVerb(verb)) return t(`audit.verb.${verb}`);
  const tail = verb.slice(verb.lastIndexOf("_") + 1);
  if (isVerb(tail)) return t(`audit.verb.${tail}`);
  return t(KIND_VERB[kind]);
}

export function auditSentence(
  entry: Pick<AuditEntry, "action" | "result" | "resource_type" | "resource_name"> & {
    kind?: string;
  },
  t: Translate,
): string {
  const kind = entryKind(entry);
  const resource = auditResourceLabel(entry.resource_type, t);
  const noun = resource.machine ? t(AUDIT_KIND_LABEL[kind]) : resource.text;
  const name = entry.resource_name?.trim();
  const named = auditActionLabel(entry.action);
  const verb = verbOf(entry.action, kind, t);
  if (!name)
    return named.kind === "named"
      ? t(named.key)
      : t("audit.sentence.plain", { resource: noun, verb });
  const subject = t("audit.sentence.quoted", { name });
  return named.kind === "named"
    ? t("audit.sentence.named", { label: t(named.key), subject })
    : t("audit.sentence.verb", { subject, verb });
}

export function auditKindCounts(
  entries: readonly (Pick<AuditEntry, "action" | "result"> & { kind?: string })[],
): Record<AuditKind, number> {
  const counts: Record<AuditKind, number> = {
    approval: 0,
    run: 0,
    change: 0,
    created: 0,
    error: 0,
    access: 0,
  };
  for (const entry of entries) counts[entryKind(entry)] += 1;
  return counts;
}

export type AuditKindFacet = components["schemas"]["AuditKindFacet"];
export type AuditChipCounts = Readonly<Record<"all" | AuditKind, number>>;

export function auditChipCounts(
  entries: readonly (Pick<AuditEntry, "action" | "result"> & { kind?: string })[],
  facet?: AuditKindFacet | undefined,
): AuditChipCounts {
  if (facet) return facet;
  return { all: entries.length, ...auditKindCounts(entries) };
}

export type AuditJumpKind = "conversation" | "workflow" | "agent" | "run";

export interface AuditJump {
  kind: AuditJumpKind;
  href: string;
  label: TranslationKey;
}

export function auditJumps(
  entry: Pick<AuditEntry, "conversation_id" | "workflow_id" | "task_id" | "execution_id">,
): AuditJump[] {
  const jumps: AuditJump[] = [];
  if (entry.conversation_id)
    jumps.push({
      kind: "conversation",
      href: conversationHref(entry.conversation_id),
      label: "audit.jump.conversation",
    });
  if (entry.workflow_id)
    jumps.push({
      kind: "workflow",
      href: workflowHref(entry.workflow_id),
      label: "audit.jump.workflow",
    });
  if (entry.task_id)
    jumps.push({ kind: "agent", href: taskHref(entry.task_id), label: "audit.jump.agent" });
  if (entry.execution_id)
    jumps.push({ kind: "run", href: runHref(entry.execution_id), label: "audit.jump.run" });
  return jumps;
}

export function auditEffects(
  details: Readonly<Record<string, string | number | boolean | null>> | undefined,
): ("read" | "write" | "none")[] {
  const effect = String(details?.effect_class ?? details?.verb ?? "").toLowerCase();
  if (!effect) return [];
  if (/read|get|list|search|fetch/.test(effect)) return ["read", "none"];
  if (/write|create|update|delete|send|post|put|patch/.test(effect)) return ["write"];
  return [];
}
