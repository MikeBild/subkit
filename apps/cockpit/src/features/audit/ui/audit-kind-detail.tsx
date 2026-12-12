import { useQuery } from "@tanstack/react-query";
import { Pill } from "@ui/atoms/pill";
import { Skel } from "@ui/atoms/skeleton";
import { ROLE_ICON } from "@ui/lib/flow-vocabulary";
import { TechDetail } from "@ui/molecules/error-notice";
import { ArrowRight, Check, X } from "lucide-react";
import { apiCall } from "@/api/call";
import { absolute } from "@/app/links";
import { Button, FactList } from "@/components/cockpit/patterns";
import { useRunStepVocabulary } from "@/features/workflows";
import { useI18n } from "@/lib/i18n-context";
import { auditChangeValue, changeFieldLabel } from "../model/audit-change-copy";
import { auditReasonLabel, auditResultLabel } from "../model/audit-entries";
import { type AuditKind, auditEffects, auditJumps } from "../model/audit-kinds";
import { accessLabel, sourceLabel } from "../model/audit-labels";
import { auditStepLabels } from "../model/audit-steps";
import type { TimelineEntry } from "../model/audit-timeline-model";

type Field = readonly [label: string, value: string];

function Fields({ fields }: { fields: readonly Field[] }) {
  if (fields.length === 0) return null;
  return (
    <FactList
      layout="stacked"
      testId="audit-kind-facts"
      items={fields.map(([label, value]) => ({ label, value }))}
    />
  );
}

function duration(ms: number | null): string {
  if (ms === null) return "";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function useRunSteps(executionId: string | null) {
  return useQuery({
    queryKey: ["run-steps", executionId],
    enabled: executionId !== null,
    queryFn: () => apiCall("get", "/v1/executions/{id}/steps", { path: { id: executionId ?? "" } }),
    retry: false,
  });
}

function RunSteps({
  executionId,
  workflowId,
  versionId,
}: {
  executionId: string;
  workflowId: string | null;
  versionId: string | null;
}) {
  const { t } = useI18n();
  const steps = useRunSteps(executionId);
  const vocabulary = useRunStepVocabulary({
    workflow_id: workflowId,
    workflow_version_id: versionId,
  });
  if (steps.isPending)
    return (
      <span role="status" aria-label={t("audit.detail.stepsLoading")}>
        <Skel.Line />
      </span>
    );
  const items = steps.data?.items ?? [];
  if (items.length === 0)
    return <p className="text-xs text-muted-foreground">{t("audit.detail.noSteps")}</p>;
  const labels = auditStepLabels(items, vocabulary);
  const summary = items
    .map((step, index) => `${labels[index]?.label ?? ""} ${step.status === "failed" ? "✕" : "✓"}`)
    .join(", ");
  return (
    <ol
      aria-label={`${t("audit.detail.steps")}: ${summary}`}
      className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0"
      data-testid="audit-run-steps"
    >
      {items.map((step, index) => {
        const failed = step.status === "failed" || step.status === "error";
        const label = labels[index];
        const Role = label ? ROLE_ICON[label.role] : null;
        return (
          <li key={`${index}-${step.step_key}`} className="flex items-center gap-1.5">
            <span
              title={step.step_key}
              className={
                failed
                  ? "inline-flex items-center gap-1 rounded-control border border-destructive/40 bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive-ink"
                  : "inline-flex items-center gap-1 rounded-control border border-success/40 bg-success/10 px-2 py-1 text-xs font-semibold text-success-ink"
              }
            >
              {failed ? (
                <X aria-hidden className="size-3" />
              ) : (
                <Check aria-hidden className="size-3" />
              )}
              {Role ? <Role aria-hidden className="size-3" /> : null}
              <span data-step-key={step.step_key}>{label?.label ?? ""}</span>
              <span className="font-normal">{duration(step.duration_ms)}</span>
            </span>
            {index < items.length - 1 ? (
              <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function detail(entry: TimelineEntry, key: string): string | null {
  const value = entry.details?.[key];
  return value === undefined || value === null || value === "" ? null : String(value);
}

export function AuditKindDetail({
  entry,
  kind,
  technicalDisclosure = "inline",
}: {
  entry: TimelineEntry;
  kind: AuditKind;
  technicalDisclosure?: "inline" | "external";
}) {
  const { t, dateTime } = useI18n();
  const missing = t("audit.timeline.notRecorded");
  const environment = detail(entry, "execution_environment") ?? detail(entry, "environment");
  const version = detail(entry, "version") ?? detail(entry, "workflow_version_id");
  const reason = auditReasonLabel(entry.reason, t);
  const reasonText =
    reason && !reason.machine && !(kind === "error" && /\bHTTP\s+\d{3}\b/i.test(reason.text))
      ? reason.text
      : null;
  const via = sourceLabel(entry.origin_source ?? entry.request_source, t);
  const fields: Field[] = [];
  if (kind === "run") {
    fields.push([t("audit.detail.result"), auditResultLabel(entry.result, t).text]);
    if (version) fields.push([t("audit.detail.version"), version]);
    if (environment) fields.push([t("audit.detail.environment"), environment]);
  }
  if (kind === "approval") {
    if (version) fields.push([t("audit.detail.version"), version]);
    if (environment) fields.push([t("audit.detail.environment"), environment]);
    const until = detail(entry, "valid_until") ?? detail(entry, "expires_at");
    fields.push([
      t("audit.detail.valid"),
      until
        ? t("audit.detail.validUntil", { date: dateTime(until) })
        : t("audit.detail.untilRevoked"),
    ]);
    fields.push([t("audit.detail.confirmedVia"), via]);
    const max = detail(entry, "max_runs") ?? detail(entry, "daily_limit");
    if (max) fields.push([t("audit.detail.limits"), t("audit.detail.maxRuns", { count: max })]);
  }
  if (kind === "change") {
    fields.push([t("audit.detail.reason"), reasonText ?? via]);
    if (version) fields.push([t("audit.detail.version"), version]);
  }
  if (kind === "created") {
    fields.push([t("audit.detail.service"), entry.resource_name ?? missing]);
    fields.push([t("audit.detail.signIn"), accessLabel(entry.access_type, t)]);
    if (environment) fields.push([t("audit.detail.environment"), environment]);
    fields.push([t("audit.detail.origin"), via]);
  }
  if (kind === "access") {
    fields.push([t("audit.detail.signIn"), accessLabel(entry.access_type, t)]);
    fields.push([t("audit.detail.via"), via]);
  }
  if (kind === "error") {
    fields.push([t("audit.detail.what"), entry.resource_name ?? entry.resource_type]);
    fields.push([t("audit.detail.consequence"), auditResultLabel(entry.result, t).text]);
    fields.push([t("audit.detail.status"), reasonText ?? missing]);
  }
  const effects = kind === "approval" ? auditEffects(entry.details) : [];
  const tech: [string, string][] = [
    [t("audit.timeline.actionCode"), entry.action],
    ...(entry.reason ? [[t("audit.column.reason"), entry.reason] as [string, string]] : []),
    ...(entry.correlation_id
      ? [[t("audit.timeline.operation"), entry.correlation_id] as [string, string]]
      : []),
    ...(entry.trace_id ? [[t("audit.timeline.trace"), entry.trace_id] as [string, string]] : []),
    [t("audit.timeline.utc"), new Date(entry.ts).toISOString()],
  ];
  return (
    <div className="flex flex-col gap-3" data-testid="audit-kind-detail" data-kind={kind}>
      {kind === "run" && entry.execution_id ? (
        <RunSteps
          executionId={entry.execution_id}
          workflowId={entry.run?.workflow_id || entry.workflow_id}
          versionId={entry.run?.workflow_version_id ?? null}
        />
      ) : null}
      {effects.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" data-testid="audit-effects">
          {effects.map((effect) => (
            <li key={effect}>
              <Pill
                tone={effect === "write" ? "warning" : effect === "none" ? "success" : "neutral"}
              >
                {t(`audit.detail.effect.${effect}`)}
              </Pill>
            </li>
          ))}
        </ul>
      ) : null}
      {kind === "change" ? (
        entry.changes.length > 0 ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            {entry.changes.map((change) => (
              <Pill
                key={change.field}
                tone="neutral"
                className="h-auto min-h-6 whitespace-normal break-words py-1"
              >
                {`${changeFieldLabel(change.field, t)}: ${auditChangeValue(change.field, change.before, entry.resource_type, t)} → ${auditChangeValue(change.field, change.after, entry.resource_type, t)}`}
              </Pill>
            ))}
          </span>
        ) : (
          <p className="text-xs text-muted-foreground">{t("audit.detail.noDiff")}</p>
        )
      ) : null}
      <Fields fields={fields} />
      {kind === "error" && technicalDisclosure === "inline" ? (
        <TechDetail
          layout="block"
          kind="audit"
          disclosureLabel={t("audit.detail.technical")}
          title={t("audit.detail.technical")}
          testId="audit-error-tech"
          rows={tech}
        />
      ) : null}
      <AuditJumps entry={entry} />
    </div>
  );
}

export function AuditJumps({ entry }: { entry: TimelineEntry }) {
  const { t } = useI18n();
  const jumps = auditJumps(entry);
  if (jumps.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="audit-jumps">
      {jumps.map((jump) => (
        <Button key={jump.kind} asChild variant="outline" size="sm">
          <a href={absolute(jump.href)} data-testid={`audit-jump-${jump.kind}`}>
            {t(jump.label)}
          </a>
        </Button>
      ))}
    </div>
  );
}
