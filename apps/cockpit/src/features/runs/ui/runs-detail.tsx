import type { components } from "@cli-core/engine-api/openapi";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Skeleton } from "@ui/atoms/skeleton";
import { STATUS_TONE } from "@ui/lib/status-vocabulary";
import { cn } from "@ui/lib/utils";
import { ErrorNotice } from "@ui/molecules/error-notice";
import { Check, ChevronRight, Minus, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { useActorDirectory } from "@/app/actor-directory";
import { actorDirectoryName } from "@/app/actor-directory-model";
import { absolute, runHref, workflowHref } from "@/app/links";
import { useSession } from "@/app/session";
import { useNameIndex } from "@/app/use-decisions";
import {
  ActionButton,
  CodeBlock,
  DataState,
  type Fact,
  FactList,
  RecordSheet,
  Section,
  StatusBadge,
  StatusRail,
  StatusStrip,
  SummaryLine,
  statusStateWord,
  statusTone,
  TechnicalDetails,
} from "@/components/cockpit/patterns";
import { RefusalReasonLine } from "@/components/cockpit/refusal-reason";
import { MISSING } from "@/components/cockpit/table-columns";
import { connectorService, useConnectorRecords } from "@/features/connectors";
import { connectorAuthState } from "@/features/connectors/model";
import { refusedSignIn } from "@/features/grants";
import {
  DeviceStepTimeline,
  RunResultDocument,
  RunStepGraph,
  RunWhy,
  runFailureKind,
  runFailureRows,
  runGraphSteps,
  runResultMarkdown,
  useDeviceSteps,
} from "@/features/operations";
import { useCurrentVersionDag } from "@/features/workflows";
import { definitionKind, stepDefinitionsOf, stepKindKey } from "@/features/workflows/model";
import { reportFailure } from "@/lib/action-failure";
import { pluralKey, type TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { LabelText } from "@/lib/machine-label";
import { hideTechnicalIdentifiers } from "@/lib/presentation";
import { remedyFor } from "@/lib/remedy";
import { statusLabel } from "@/lib/status-label";
import type { BadgeTone } from "@/lib/status-tone";
import {
  payloadEvidence,
  runDurationMs,
  runPermissionEvidence,
  runVerdict,
  stepEffectKind,
  stepWasHeld,
  stoppingStep,
  truncatedSteps,
} from "../model/run-outcome";
import { runIsLive, runRail } from "../model/run-rail";
import {
  formatRunDuration,
  isExecutionRecord,
  type OutcomeSentence,
  previewText,
  protectedDiagnosticsSentence,
  type RunFact,
  rerunFailureText,
  runCaller,
  runCostFacts,
  runOutcomeSentence,
  runStatusSentence,
  runTraceEvidence,
  runTruncationSentence,
  SOURCE_KIND_KEYS,
  stepConnectorId,
  stepCredentialSnapshots,
  stepGuidance,
  stepLimitSentence,
} from "../model/runs-model";
import {
  isUncertainRun,
  RESOLVE_WRITE_PERMISSION,
  uncertainStepKeys,
} from "../model/uncertain-write";
import { ExternalMcpTaskInput } from "./external-mcp-task-input";
import { RunOutputView } from "./run-output-view";
import { RunRecordsCard } from "./run-result-card";
import { UncertainWrite } from "./uncertain-write";

type Execution = components["schemas"]["Execution"];
type ExecutionDetail = components["schemas"]["ExecutionDetail"];
type ExecutionStep = components["schemas"]["ExecutionStep"];

function Copyable({ children }: { children: ReactNode }) {
  return (
    <div className="min-w-0" data-action-scope="copy">
      {children}
    </div>
  );
}

function OutcomeText({ sentence }: { sentence: OutcomeSentence }) {
  return (
    <>
      {sentence.lead}
      {sentence.cause ? <LabelText label={sentence.cause} /> : null}
      {sentence.tail}
    </>
  );
}

function useRerun(run: Execution, onStarted: (id: string) => void) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["run", run.id, "rerun-safety"],
    queryFn: () => apiCall("get", "/v1/executions/{id}", { path: { id: run.id } }),
  });
  const safety = detail.data?.outcome.rerun_safety;
  const prepareOnly = safety?.mode === "prepare_only";
  const unavailable = !safety || safety.mode === "unavailable";
  const mutationKey = ["run-rerun", run.id];
  const pending = useIsMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    mutationKey,
    mutationFn: () =>
      apiCall("post", "/v1/executions/{id}/rerun", {
        path: { id: run.id },
        body: { async: true, ...(prepareOnly ? { hold_writes: true } : {}) },
      }),
    onSuccess: async (result) => {
      toast.success(t("runs.rerun.started"));
      await queryClient.invalidateQueries({ queryKey: ["runs"] });
      onStarted(result.execution_id);
    },
    onError: (error) =>
      reportFailure(rerunFailureText(error instanceof ApiError ? error : null, t), error),
  });
  return { mutation, pending, safety, prepareOnly, unavailable, checking: detail.isPending };
}

export function RerunAction({ run, onStarted }: { run: Execution; onStarted(id: string): void }) {
  const { t } = useI18n();
  const {
    mutation: rerun,
    pending,
    safety,
    prepareOnly,
    unavailable,
    checking,
  } = useRerun(run, onStarted);
  const running = isLive(run.status);
  const disabled = running || unavailable || checking;
  const disabledReason = running
    ? t("runs.rerun.whileRunning")
    : safety?.reason || t("runs.rerun.unavailable");
  return (
    <ActionButton
      disabled={disabled}
      disabledReason={disabledReason}
      pending={pending}
      onClick={() => rerun.mutate()}
      testId="run-rerun-open"
    >
      {t(prepareOnly ? "runs.rerun.prepare" : "runs.rerun.open")}
    </ActionButton>
  );
}

const isLive = runIsLive;

const RUN_BODY = "flex min-w-0 flex-col gap-6";
const STEP_CHAIN =
  "relative flex flex-col before:absolute before:top-3 before:bottom-3 before:left-[9px] before:w-px before:bg-border";
const PANEL = "rounded-xl border bg-card p-6";
const LOADING_STEPS = 3;

function RunStepsSkeleton({ page }: { page: boolean }) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-busy="true"
      className={RUN_BODY}
      data-testid="run-detail-loading"
      data-slot="run-steps-skeleton"
    >
      <span className="sr-only">{t("platform.inProgress")}</span>
      {page ? (
        <div aria-hidden className={PANEL}>
          <div className="flex flex-wrap gap-6">
            {Array.from({ length: LOADING_STEPS }, (_, index) => (
              <div key={index} className="flex items-center gap-3">
                <Skeleton className="size-8 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div aria-hidden className={PANEL}>
        <div className="mb-3 flex items-center gap-3">
          <Skeleton className="size-8 rounded-lg" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
      <div aria-hidden className="flex flex-col gap-3">
        <Skeleton className="h-6 w-24" />
        <ol className={STEP_CHAIN}>
          {Array.from({ length: LOADING_STEPS }, (_, index) => (
            <li key={index} className="relative flex w-full items-start gap-3 pb-3">
              <Skeleton className="relative z-10 mt-0.5 size-5 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <Skeleton className={cn("h-5", index % 2 ? "w-1/3" : "w-1/2")} />
                <Skeleton className="h-4 w-32" />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function RunDetailSkeleton() {
  return (
    <div className={RUN_BODY} data-slot="run-detail-skeleton">
      <StatusStrip tone="info" line="" loading />
      <SummaryLine text="" loading />
      <FactList items={[]} loading={1} />
      <RunStepsSkeleton page />
    </div>
  );
}

export function RunDetail({ run, page = false }: { run: Execution; page?: boolean }) {
  const { t, dateTime, locale } = useI18n();
  const router = useRouter();
  const session = useSession();
  const directory = useActorDirectory(true);
  const [openStep, setOpenStep] = useState<number | null>(null);
  const detail = useQuery({
    queryKey: ["run", run.id],
    queryFn: () => apiCall("get", "/v1/executions/{id}", { path: { id: run.id } }),
  });
  const steps = useQuery({
    queryKey: ["run-steps", run.id],
    queryFn: () => apiCall("get", "/v1/executions/{id}/steps", { path: { id: run.id } }),
  });
  const cost = useQuery({
    queryKey: ["run-cost", run.id],
    queryFn: () => apiCall("get", "/v1/executions/{id}/cost", { path: { id: run.id } }),
  });
  const current: Execution = isExecutionRecord(detail.data) ? detail.data : run;
  const kindOf = useRunStepKind(current);
  const outcome =
    isExecutionRecord(detail.data) && (detail.data as ExecutionDetail).outcome
      ? (detail.data as ExecutionDetail).outcome
      : null;
  const stepItems: ExecutionStep[] = steps.data?.items ?? [];
  const deviceSteps = useDeviceSteps(run.id);
  const failing = stoppingStep(stepItems, outcome);
  const errorEvidence = failing ? previewText(failing.error) : null;
  const limitSentence = stepLimitSentence(failing, t, locale);
  const protectedSentence = protectedDiagnosticsSentence(failing, t);
  const payload = payloadEvidence(stepItems, current.status, outcome);
  const statusWord = (status: string) => statusLabel(t, status);
  const truncated = truncatedSteps(stepItems);
  const verdict = runVerdict(current.status, outcome, t, statusWord, truncated);
  const failed = verdict.tone !== null;
  const held = outcome?.kind === "held";
  const sentence = verdict.truncated
    ? runTruncationSentence(truncated, t)
    : outcome
      ? runOutcomeSentence(outcome, t)
      : failed
        ? runStatusSentence(statusWord(current.status), t)
        : null;

  const canReadWorkflows = session.permissions.includes("workflow:read");
  const executionAuthority = useQuery({
    queryKey: ["run-authority", current.workflow_id, current.execution_authority_id],
    enabled: Boolean(canReadWorkflows && current.workflow_id && current.execution_authority_id),
    queryFn: () =>
      apiCall("get", "/v1/workflows/{id}/execution-authorities/{authority_id}", {
        path: {
          id: current.workflow_id ?? "",
          authority_id: current.execution_authority_id ?? "",
        },
      }),
  });
  const patch = useQuery({
    queryKey: ["run-open-repair", current.workflow_id],
    enabled: failed && canReadWorkflows && Boolean(current.workflow_id),
    queryFn: () =>
      apiCall("get", "/v1/patch-candidates", {
        query: { status: "proposed", workflow_id: current.workflow_id ?? "", limit: 1 },
      }),
  });
  const connectorId = outcome?.cause_class === "auth_failed" ? stepConnectorId(failing) : null;
  const connector = useQuery({
    queryKey: ["connector", connectorId ?? ""],
    enabled: connectorId !== null && session.permissions.includes("connector:read"),
    queryFn: () => apiCall("get", "/v1/connectors/{id}", { path: { id: connectorId ?? "" } }),
  });
  const authState = connectorId
    ? {
        connectorId,
        state:
          connector.data && typeof connector.data === "object"
            ? connectorAuthState(connector.data)
            : "unproven",
      }
    : outcome?.cause_class === "connector_unavailable"
      ? refusedSignIn(outcome.connector)
      : null;
  const rerun = useRerun(current, (next) => router.history.push(absolute(runHref(next))));
  const rerunnable =
    current.source_kind === "saved" &&
    Boolean(current.workflow_id) &&
    Boolean(current.workflow_version_id);
  const remedy =
    failed || held
      ? remedyFor({
          workflowId: current.workflow_id,
          executionId: current.id,
          patch: patch.data?.items?.[0] ?? null,
          authState,
          held: held || outcome?.cause_class === "authority_mismatch",
          causeClass: outcome?.cause_class ?? null,
          canRun:
            session.permissions.includes("workflow:run") &&
            rerunnable &&
            !rerun.unavailable &&
            !isLive(current.status),
          canChat: session.permissions.includes("conversation:write"),
          prompt: t("remedy.chatPrompt"),
        })
      : null;
  const payloadLabel = payload?.preview
    ? t("runs.detail.preview")
    : payload?.stepKey
      ? t("runs.detail.outputOfStep", { step: payload.stepKey })
      : t("tool.result");
  const duration =
    runDurationMs(current) === null ? null : formatRunDuration(locale, runDurationMs(current) ?? 0);

  const permissionEvidence = runPermissionEvidence(
    current as Execution & {
      permission_basis?: unknown;
      permission_phase?: unknown;
      permission_checked_at?: unknown;
    },
  );

  const facts: Fact[] = (
    [
      [t("runs.detail.runId"), current.id],
      ...(current.workflow_version_id
        ? [[t("authority.version"), current.workflow_version_id] as RunFact]
        : []),
      [t("runs.column.started"), current.started_at ? dateTime(current.started_at) : MISSING],
      [t("runs.detail.finished"), current.finished_at ? dateTime(current.finished_at) : MISSING],
      [t("runs.column.duration"), duration ?? MISSING],
      [
        t("resource.field.kind"),
        t(SOURCE_KIND_KEYS[current.source_kind] ?? "runs.sourceKind.saved"),
      ],
      ...runCostFacts(cost.data, t, locale),
    ] as RunFact[]
  ).map(([label, value, full]) => ({
    label,
    value: full ? <span title={full}>{value}</span> : value,
  }));
  const trace = runTraceEvidence(current, session.permissions.includes("audit:read"));
  facts.push({
    label: t("audit.detail.trace"),
    value: trace.id ? (
      trace.href ? (
        <a
          href={absolute(trace.href)}
          className="underline underline-offset-4"
          data-testid="run-detail-trace-audit"
        >
          {trace.id}
        </a>
      ) : (
        trace.id
      )
    ) : (
      MISSING
    ),
  });
  const caller = runCaller(current, directory, t);
  const stepNames = useNameIndex(session.permissions, true);
  const step = openStep === null ? null : (stepItems[openStep] ?? null);
  const plannedSteps = (outcome as { planned_steps?: number | null } | null)?.planned_steps;
  const rail = runRail({
    status: current.status,
    steps: stepItems,
    planned: plannedSteps,
    nameOf: (index) => {
      const item = stepItems[index];
      if (!item) return t("workflowFlow.stepNumber", { number: index + 1 });
      const connector = stepConnectorId(item);
      return (connector ? stepNames.connector.get(connector) : null) ?? t(kindOf(item));
    },
  });
  const stateWord = held ? verdict.label : statusStateWord(t, rail.state);
  const railLine = rail.current
    ? rail.state === "failed"
      ? t("status.phase.stepFailed", {
          state: stateWord,
          step: rail.current.number,
          total: rail.current.total,
          name: rail.current.name,
        })
      : `${stateWord} · ${t("status.phase.step", {
          step: rail.current.number,
          total: rail.current.total,
          name: rail.current.name,
        })}`
    : stateWord;
  const railTitle =
    [current.started_at ? dateTime(current.started_at) : null, duration]
      .filter(Boolean)
      .join(" · ") || undefined;
  return (
    <div className={RUN_BODY} data-testid="run-detail-body">
      {(failed || held) && sentence ? (
        <ErrorNotice
          testId="run-detail-cause"
          kind={runFailureKind(outcome?.cause_class ?? null, current.status)}
          tone={held || verdict.tone !== "critical" ? "warning" : "danger"}
          title={held ? t("workflow.preview.held") : verdict.label}
          body={
            <span className="flex flex-col gap-1">
              <span data-testid="run-detail-outcome">
                <OutcomeText sentence={sentence} />
              </span>
              <RefusalReasonLine
                reason={outcome?.refusal_reason}
                testId="run-detail-refusal-reason"
                className="block text-xs"
              />
              {limitSentence ? (
                <span className="text-xs" data-testid="run-detail-limit">
                  {limitSentence}
                </span>
              ) : null}
              {protectedSentence ? (
                <span className="text-xs" data-testid="run-detail-protected-diagnostics">
                  {protectedSentence}
                </span>
              ) : null}
              {stepGuidance(failing) ? (
                <span className="text-xs">{stepGuidance(failing)}</span>
              ) : null}
            </span>
          }
          primary={
            remedy
              ? {
                  label: t(remedy.labelKey),
                  onClick: () =>
                    remedy.kind === "retry"
                      ? rerun.mutation.mutate()
                      : router.history.push(absolute(remedy.href)),
                  pending: remedy.kind === "retry" && rerun.pending,
                  testId: "run-detail-cause-remedy",
                }
              : undefined
          }
          rows={runFailureRows(
            {
              runId: current.id,
              stepKey: failing?.step_key ?? null,
              cause: outcome?.cause_class ?? null,
              finishedAt: current.finished_at ?? null,
            },
            {
              runId: t("runs.detail.runId"),
              step: t("workflowFlow.sheet.key"),
              code: t("error.code"),
              finished: t("runs.detail.finished"),
            },
            dateTime,
          )}
        />
      ) : isUncertainRun(current.status) ? (
        <UncertainWrite
          runId={current.id}
          stepKeys={uncertainStepKeys(current, stepItems)}
          canResolve={session.permissions.includes(RESOLVE_WRITE_PERMISSION)}
        />
      ) : current.status === "waiting_for_mcp_task" ? (
        <ExternalMcpTaskInput
          executionId={current.id}
          canAnswer={session.permissions.includes("execution:abort")}
        />
      ) : isLive(current.status) ? (
        <StatusStrip
          tone={STATUS_TONE[rail.state]}
          rail
          testId="run-detail-progress"
          line={
            <StatusRail
              state={rail.state}
              steps={rail.steps}
              label={railLine}
              live={false}
              {...(railTitle ? { title: railTitle } : {})}
              testId="run-detail-rail"
            />
          }
        />
      ) : (
        <StatusStrip
          tone={STATUS_TONE[rail.state]}
          rail
          testId="run-detail-done"
          line={
            <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
              <StatusRail
                state={rail.state}
                steps={rail.steps}
                label={stateWord}
                live={false}
                {...(railTitle ? { title: railTitle } : {})}
                testId="run-detail-rail"
              />
              <span data-testid="run-detail-outcome">
                {sentence && outcome?.output_contract === "violated" ? (
                  <OutcomeText sentence={sentence} />
                ) : (
                  t(pluralKey("runs.strip.done", stepItems.length), {
                    count: stepItems.length,
                    duration: duration ?? MISSING,
                  })
                )}
              </span>
            </span>
          }
        />
      )}
      <SummaryLine
        text={[current.started_at ? dateTime(current.started_at) : null, duration]
          .filter(Boolean)
          .join(" · ")}
        testId="run-detail-summary"
      />
      <FactList
        testId="run-detail-caller"
        items={[
          {
            label: t("runs.caller.label"),
            value: (
              <span className="inline-flex flex-wrap items-center gap-2">
                <span>{[caller.who, caller.channel].filter(Boolean).join(" · ")}</span>
                <StatusBadge state={caller.state} label={t(caller.stateLabel)} />
              </span>
            ),
          },
        ]}
      />
      {detail.error || steps.error ? (
        <DataState
          state="error"
          line={t("runs.detail.loadFailed")}
          onRetry={() => {
            void detail.refetch();
            void steps.refetch();
          }}
          testId="run-detail-error-state"
        />
      ) : steps.isPending ? (
        <RunStepsSkeleton page={page} />
      ) : (
        <>
          {page ? (
            <RunStepGraph
              steps={runGraphSteps(
                stepItems,
                (outcome as { planned_steps?: number | null } | null)?.planned_steps ?? null,
                current.status === "succeeded" && !held,
              )}
              testId="run-detail-graph"
            />
          ) : null}
          <RunRecordsCard
            detail={detail.data}
            title={verdict.label}
            duration={duration}
            testId="run-detail-result-card"
          />
          <RunResultDocument
            result={runResultMarkdown(detail.data)}
            empty={
              page && !payload
                ? t(isLive(current.status) ? "ops.run.resultPending" : "ops.run.resultNone")
                : undefined
            }
            testId="run-detail-result"
          />
          {payload ? (
            <RunOutputView
              value={payload.text}
              label={payloadLabel}
              testId="run-detail-output-view"
            />
          ) : null}
          <Section label={t("runs.detail.steps")} testId="run-detail-steps">
            <RunStepChain
              steps={stepItems}
              connectorNames={stepNames.connector}
              kindOf={kindOf}
              onOpen={setOpenStep}
            />
            <DeviceStepTimeline
              steps={deviceSteps}
              executionId={current.id}
              testId="run-detail-device-steps"
            />
            {step && openStep !== null ? (
              <RunStepSheet
                step={step}
                index={openStep}
                kindOf={kindOf}
                onClose={() => setOpenStep(null)}
              />
            ) : null}
          </Section>
          <div className="flex flex-col gap-6">
            <RunWhy
              testId="run-detail-why"
              rows={caller.why
                .map(([label, value, full]) => ({
                  label,
                  value:
                    label === t("authority.usedByRun") &&
                    current.execution_authority_id &&
                    current.workflow_id &&
                    canReadWorkflows ? (
                      <a
                        href={absolute(`${workflowHref(current.workflow_id)}#workflow-automation`)}
                        title={current.execution_authority_id}
                        data-testid="run-detail-authority-workflow"
                      >
                        {value}
                      </a>
                    ) : full ? (
                      <span title={full}>{value}</span>
                    ) : (
                      value
                    ),
                }))
                .concat([
                  {
                    label: t("runs.permission.label"),
                    value: permissionEvidence
                      ? `${t(`runs.permission.${permissionEvidence.basis}`)} · ${t(`runs.permission.${permissionEvidence.phase}`, { when: dateTime(permissionEvidence.checkedAt) })}`
                      : t("runs.caller.unknown"),
                  },
                  ...(current.execution_authority_id
                    ? [
                        {
                          label: t("runs.permission.authorizedBy"),
                          value:
                            actorDirectoryName(
                              directory,
                              "user",
                              executionAuthority.data?.created_by ?? null,
                            ) ??
                            actorDirectoryName(
                              directory,
                              "system_account",
                              executionAuthority.data?.created_by ?? null,
                            ) ??
                            t("runs.permission.authorizedByUnknown"),
                        },
                      ]
                    : []),
                  ...(executionAuthority.data
                    ? [
                        {
                          label: t("ops.run.approvedAt"),
                          value: dateTime(executionAuthority.data.created_at),
                        },
                      ]
                    : []),
                  {
                    label: t("authority.environment"),
                    value:
                      (current as Execution & { execution_environment?: string })
                        .execution_environment === "prod"
                        ? t("authority.production")
                        : (current as Execution & { execution_environment?: string })
                              .execution_environment === "dev"
                          ? t("authority.development")
                          : MISSING,
                  },
                  ...(executionAuthority.data
                    ? [
                        {
                          label: t("authority.limit.label"),
                          value: executionAuthority.data.valid_until
                            ? t("ops.run.validUntil", {
                                date: dateTime(executionAuthority.data.valid_until),
                              })
                            : t("authority.limit.untilRevoked"),
                        },
                        {
                          label: t("authority.runs"),
                          value:
                            executionAuthority.data.max_runs === null
                              ? t("ops.approval.noLimit")
                              : String(executionAuthority.data.max_runs),
                        },
                      ]
                    : []),
                ])}
            />
            <TechnicalDetails testId="run-detail-technical">
              <FactList items={facts} testId="run-detail-facts" />
              {errorEvidence && failing ? (
                <Copyable>
                  <CodeBlock
                    label={t("runs.detail.errorOfStep", { step: failing.step_key })}
                    code={hideTechnicalIdentifiers(errorEvidence, t("tool.referenceHiddenInline"))}
                    testId="run-detail-error"
                  />
                </Copyable>
              ) : null}
              {payload ? (
                <Copyable>
                  <CodeBlock
                    label={payloadLabel}
                    code={hideTechnicalIdentifiers(payload.text, t("tool.referenceHiddenInline"))}
                    testId="run-detail-result"
                  />
                </Copyable>
              ) : null}
            </TechnicalDetails>
          </div>
        </>
      )}
    </div>
  );
}

const STEP_MARK: Record<BadgeTone, string> = {
  ok: "bg-success/10 text-success-ink",
  info: "bg-accent/10 text-info-ink",
  accent: "bg-accent text-accent-foreground",
  warn: "bg-warning/10 text-warning-ink",
  error: "bg-destructive/10 text-destructive-ink",
  neutral: "bg-muted text-muted-foreground",
};

type StepKindOf = (step: ExecutionStep) => TranslationKey;

function useRunStepKind(run: Pick<Execution, "workflow_id" | "workflow_version_id">): StepKindOf {
  const session = useSession();
  const records = useConnectorRecords();
  const version = useCurrentVersionDag(
    run.workflow_id ?? "",
    run.workflow_version_id,
    null,
    session.permissions.includes("workflow:read"),
  );
  const definitions = useMemo(() => stepDefinitionsOf(version.data), [version.data]);
  return (step) => {
    const id = stepConnectorId(step);
    const record = id ? records.find((item) => item.id === id) : undefined;
    const service = record ? connectorService(record) : null;
    const definition = definitions.get(step.step_key);
    return stepKindKey(
      definition ? definitionKind(definition, service) : { kind: step.kind, service },
    );
  };
}

function RunStepChain({
  steps,
  connectorNames,
  kindOf,
  onOpen,
}: {
  steps: readonly ExecutionStep[];
  connectorNames: ReadonlyMap<string, string>;
  kindOf: StepKindOf;
  onOpen(index: number): void;
}) {
  const { t, locale } = useI18n();
  if (steps.length === 0)
    return <p className="text-sm text-muted-foreground">{t("runs.detail.noSteps")}</p>;
  return (
    <ol className={STEP_CHAIN} data-testid="run-detail-step-chain">
      {steps.map((item, index) => {
        const held = stepWasHeld(item);
        const tone = held ? "warn" : statusTone(item.status);
        const connector = stepConnectorId(item);
        const effect = stepEffectKind(item);
        const Mark = tone === "ok" ? Check : tone === "error" ? X : Minus;
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onOpen(index)}
              className="relative flex w-full items-start gap-3 rounded-md pb-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&:hover_[data-slot=step-title]]:underline"
              data-testid={`run-detail-step-${index}`}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-10 mt-0.5 inline-grid size-5 shrink-0 place-items-center rounded-full [&_svg]:size-3",
                  STEP_MARK[tone],
                )}
              >
                <Mark />
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-medium underline-offset-4" data-slot="step-title">
                  {[
                    t("workflowFlow.stepNumber", { number: index + 1 }),
                    t(kindOf(item)),
                    connector ? (connectorNames.get(connector) ?? null) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {[
                    held ? t("workflow.preview.held") : statusLabel(t, item.status),
                    effect ? t(effect === "read" ? "sideEffects.read" : "sideEffects.write") : null,
                    item.duration_ms === null ? null : formatRunDuration(locale, item.duration_ms),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function RunStepIdentityFacts({
  snapshots,
  connectorNames,
}: {
  snapshots: ReturnType<typeof stepCredentialSnapshots>;
  connectorNames: ReadonlyMap<string, string>;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 flex-col gap-3 [&_[data-slot=fact-list]>div]:grid-cols-1">
      <p className="text-sm text-muted-foreground">{t("runs.step.identityEvidence")}</p>
      {snapshots.length ? (
        snapshots.map((snapshot, position) => (
          <FactList
            key={position}
            items={[
              {
                label: t("inbox.resource.connector"),
                value: connectorNames.get(snapshot.connector_id) ?? t("runs.caller.unknown"),
              },
              {
                label: t("connectorDetail.connection.speaksAs"),
                value: snapshot.identity ? (
                  <span className="[overflow-wrap:anywhere]">
                    {snapshot.identity.subject} · {snapshot.identity.issuer}
                  </span>
                ) : (
                  t("runs.caller.unknown")
                ),
              },
              {
                label: t("authority.environment"),
                value: t(
                  snapshot.environment === "prod"
                    ? "authority.production"
                    : "authority.development",
                ),
              },
              {
                label: t("runs.step.credentialGeneration"),
                value: snapshot.credential_generation ?? snapshot.access_token_version ?? MISSING,
              },
            ]}
          />
        ))
      ) : (
        <p>{t("runs.caller.unknown")}</p>
      )}
    </div>
  );
}

function RunStepSheet({
  step,
  index,
  kindOf,
  onClose,
}: {
  step: ExecutionStep;
  index: number;
  kindOf: StepKindOf;
  onClose(): void;
}) {
  const { t, locale } = useI18n();
  const session = useSession();
  const names = useNameIndex(session.permissions, true);
  const snapshots = stepCredentialSnapshots(step);
  const evidence = [
    { key: "error", label: t("runs.step.error"), text: previewText(step.error) },
    {
      key: "output",
      label: t("runs.step.output"),
      text: previewText(step.output_preview ?? step.result_preview),
    },
  ].flatMap((entry) => (entry.text === null ? [] : [{ ...entry, text: entry.text }]));
  return (
    <RecordSheet
      open
      onOpenChange={(next) => !next && onClose()}
      size="wide"
      title={[t("workflowFlow.stepNumber", { number: index + 1 }), t(kindOf(step))].join(" · ")}
      badge={
        <StatusBadge
          state={stepWasHeld(step) ? "pending" : step.status}
          label={stepWasHeld(step) ? t("workflow.preview.held") : undefined}
        />
      }
      testId="run-step-sheet"
      closeTestId="run-step-close"
    >
      <FactList
        items={[
          {
            label: t("runs.column.duration"),
            value:
              step.duration_ms === null ? MISSING : formatRunDuration(locale, step.duration_ms),
          },
        ]}
      />
      <Section label={t("connectorDetail.connection.speaksAs")} testId="run-step-identities">
        <RunStepIdentityFacts snapshots={snapshots} connectorNames={names.connector} />
      </Section>
      <RunOutputView
        value={step.output_preview ?? step.result_preview}
        label={t("runs.step.output")}
        testId="run-step-output-view"
      />
      {evidence.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="run-step-nothing">
          {t("runs.step.nothingRecorded")}
        </p>
      ) : null}
      <TechnicalDetails testId="run-step-technical">
        <FactList
          items={[
            {
              label: t("workflowFlow.sheet.key"),
              value: <span className="break-all font-mono text-xs">{step.step_key}</span>,
              testId: "run-step-key",
            },
          ]}
        />
        {evidence.map(({ key, label, text }) => (
          <Copyable key={key}>
            <CodeBlock
              label={label}
              code={hideTechnicalIdentifiers(text, t("tool.referenceHiddenInline"))}
              testId={`run-step-${key}`}
            />
          </Copyable>
        ))}
      </TechnicalDetails>
    </RecordSheet>
  );
}
