import type { Translate, TranslationKey } from "@/lib/i18n";
import { actorTypeLabel } from "./audit-entries";
import { auditActorDisplay, type IdentityOption, type TimelineEntry } from "./audit-timeline-model";

type AuditRun = NonNullable<TimelineEntry["run"]>;

const TRIGGER_KEYS: Record<AuditRun["trigger"], TranslationKey> = {
  person: "audit.run.startedBy",
  system_account: "audit.run.startedBy",
  schedule: "audit.run.schedule",
  webhook: "audit.run.webhook",
  approval: "audit.run.approval",
  engine: "audit.run.engine",
  unknown: "audit.run.unknownStart",
};

function workflowOf(run: AuditRun, t: Translate): string {
  const name = run.workflow_name?.trim();
  return name ? t("audit.run.quoted", { name }) : t("audit.run.unnamed");
}

function starterOf(run: AuditRun, identities: readonly IdentityOption[], t: Translate): string {
  const known = run.actor_id
    ? identities.find((identity) => identity.id === run.actor_id)
    : undefined;
  if (known && known.label !== known.id) return known.label;
  return t(run.trigger === "system_account" ? "audit.run.someAccount" : "audit.run.somePerson");
}

export function auditRunActor(
  run: AuditRun,
  identities: readonly IdentityOption[],
  t: Translate,
): string {
  return t(TRIGGER_KEYS[run.trigger], {
    workflow: workflowOf(run, t),
    who: starterOf(run, identities, t),
  });
}

export function auditActorLine(
  entry: Pick<TimelineEntry, "actor_type" | "actor_id" | "run">,
  identities: readonly IdentityOption[],
  t: Translate,
): string {
  if (entry.run) return auditRunActor(entry.run, identities, t);
  return auditActorDisplay(
    entry,
    identities,
    (kind) => actorTypeLabel(kind, t).text,
    t("audit.timeline.notRecorded"),
  );
}

export interface AuditRunFact {
  label: string;
  value: string;
}

export function auditRunFacts(
  entry: Pick<TimelineEntry, "actor_type" | "actor_id" | "run">,
  identities: readonly IdentityOption[],
  t: Translate,
): AuditRunFact[] | null {
  const { run } = entry;
  if (!run) return null;
  const workflow = workflowOf(run, t);
  const actorType = entry.actor_type === "unknown" ? run.actor_type : entry.actor_type;
  return [
    { label: t("audit.column.actor"), value: auditRunActor(run, identities, t) },
    { label: t("audit.timeline.actorType"), value: actorTypeLabel(actorType, t).text },
    {
      label: t("audit.run.label"),
      value:
        run.workflow_version === null
          ? workflow
          : t("audit.run.version", { workflow, version: run.workflow_version }),
    },
  ];
}
