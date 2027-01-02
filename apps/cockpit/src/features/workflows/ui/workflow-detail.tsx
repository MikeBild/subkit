import { useQueries, useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Button } from "@ui/atoms/button";
import { Skeleton } from "@ui/atoms/skeleton";
import type { FlowStep } from "@ui/lib/flow-vocabulary";
import { runOutcomeOf } from "@ui/lib/run-history";
import { cn } from "@ui/lib/utils";
import { EmptyState } from "@ui/molecules/empty-state";
import { DetailsPanel } from "@ui/organisms/details-panel";
import { FlowDiagram, type FlowDiagramStep } from "@ui/organisms/flow-diagram";
import { RunHistory, type RunHistoryRun } from "@ui/organisms/run-history";
import { DetailAsideSkeleton, DetailPage, DetailPageSkeleton } from "@ui/templates/detail-page";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useMemo } from "react";
import { apiCall } from "@/api/call";
import {
  chatNewHref,
  routerTarget,
  runHref,
  WORKFLOW_RUN_ANCHOR,
  workflowHref,
  workflowSectionAnchor,
  workflowSectionFromHash,
  workflowSectionHref,
} from "@/app/links";
import { LeadText, Section, StatusStrip } from "@/components/cockpit/patterns";
import { Page } from "@/components/cockpit/patterns/page";
import { useChatEntry } from "@/features/chat";
import { RunOutputView } from "@/features/runs";
import {
  PendingScheduleNotice,
  usePendingScheduleText,
} from "@/features/workflows/ui/pending-schedule-notice";
import { LOCALE_TAGS, type TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { useWorkflowRunStats } from "../api/workflow-collection";
import { useOpenRunSheet } from "../hooks/run-sheet";
import { humanizeCategory } from "../model/workflow-category";
import {
  runStatsByWorkflow,
  triggerLabel,
  type WorkflowListItem,
  type WorkflowRecord,
  workflowChain,
} from "../model/workflow-collection";
import {
  type AuthorityEnvironments,
  AVERAGE_RUNS,
  authorityKey,
  averageMs,
  configuredEnvironmentOf,
  confirmedRun,
  DETAIL_RUNS,
  latestResultValue,
  runDurationMs,
  runEnvironmentOf,
  stepAverages,
} from "../model/workflow-detail";
import { workflowDefinition, workflowStepRecords, workflowSummary } from "../model/workflow-record";
import { compactHistoryRun, finishedRuns } from "../model/workflow-run-views";
import { formatDuration } from "../model/workflow-steps";
import { useWorkflowAutomation, WorkflowStatusBlock } from "./automation-panel";
import { RunWorkflowDialog } from "./run-workflow-dialog";
import { ScheduleHistory } from "./schedule-history";
import { WorkflowInvocation } from "./workflow-invocation";
import { useBuildVersion, useWorkflowSteps } from "./workflow-steps-list";
import { WorkflowVersions } from "./workflow-versions";

const EFFECT_KEYS = {
  read: "wfc.effect.read",
  write: "wfc.effect.write",
  compute: "wfc.effect.compute",
} as const satisfies Record<"read" | "write" | "compute", TranslationKey>;

function effectOf(step: FlowStep): TranslationKey | null {
  switch (step.role) {
    case "read":
    case "write":
    case "compute":
      return EFFECT_KEYS[step.role];
    default:
      return null;
  }
}

const ENV_KEYS = {
  dev: "wfc.env.dev",
  prod: "wfc.env.prod",
} as const satisfies Record<"dev" | "prod", TranslationKey>;

function authorityOf(
  workflow: WorkflowRecord | WorkflowListItem,
): AuthorityEnvironments | undefined {
  return "authority_environments" in workflow
    ? (workflow.authority_environments as AuthorityEnvironments)
    : undefined;
}

function AuthorityLines({ environments }: { environments: AuthorityEnvironments | undefined }) {
  const { t } = useI18n();
  return (
    <ul className="flex flex-col gap-1" data-testid="workflow-detail-authority">
      {(["dev", "prod"] as const).map((env) => {
        const entry = environments?.[env] ?? null;
        return (
          <li key={env} className="flex justify-between gap-2">
            <span className="text-muted-foreground">{t(ENV_KEYS[env])}</span>
            <span>
              {t(authorityKey(entry))}
              {entry?.state === "approved" && entry.version !== null
                ? ` · ${t("wfc.version", { n: entry.version })}`
                : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const VERSION_LIST = "flex min-w-0 flex-wrap items-center gap-2";
const VERSION_ITEM = "flex min-w-0 items-center gap-2";
const VERSION_CHIP = "rounded-control border bg-card px-2 py-1";
const FLOW_NODE =
  "flex min-w-0 flex-1 flex-col gap-2 self-stretch overflow-hidden rounded-panel border bg-card p-3";
const SECTION = "flex min-w-0 flex-col gap-2";
const RESULT_LABEL = "text-sm font-semibold";

function VersionChainSkeleton() {
  return (
    <ol aria-hidden className={VERSION_LIST} data-testid="workflow-versions-loading">
      {["w-10", "w-12"].map((width, index) => (
        <li key={index} className={VERSION_ITEM}>
          {index > 0 ? <ChevronRight aria-hidden className="size-4 text-muted-foreground" /> : null}
          <span className={VERSION_CHIP}>
            <Skeleton className={cn("h-5", width)} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function WorkflowFlowSkeleton({ steps = 3 }: { steps?: number }) {
  return (
    <ol
      aria-hidden
      className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]"
      data-slot="flow-diagram-skeleton"
    >
      {Array.from({ length: steps }, (_, index) => (
        <li key={index} className="flex min-w-0 gap-2">
          <div className={FLOW_NODE}>
            <div className="flex min-w-0 items-center gap-2">
              <Skeleton className="size-6 rounded-full" />
              <Skeleton className="h-4 w-16" />
            </div>
            <Skeleton className={cn("h-5", index % 2 ? "w-1/2" : "w-3/4")} />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </li>
      ))}
    </ol>
  );
}

function ResultSkeleton({ label }: { label: string }) {
  return (
    <>
      <span className={RESULT_LABEL}>{label}</span>
      <div
        aria-hidden
        className="flex flex-col gap-2 rounded-panel border bg-card p-4"
        data-testid="workflow-result-loading"
      >
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </>
  );
}

function VersionChain({
  versions,
  loading,
}: {
  versions: readonly { id: string; version: number; note?: string | null }[];
  loading: boolean;
}) {
  const { t } = useI18n();
  if (loading) return <VersionChainSkeleton />;
  if (versions.length === 0) return <span className="text-muted-foreground">–</span>;
  return (
    <ol className={VERSION_LIST}>
      {versions.map((version, index) => (
        <li key={version.id} className={VERSION_ITEM}>
          {index > 0 ? <ChevronRight aria-hidden className="size-4 text-muted-foreground" /> : null}
          <span className={VERSION_CHIP}>
            <span className="font-semibold">{t("wfc.version", { n: version.version })}</span>
            {version.note ? <span className="text-muted-foreground"> · {version.note}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function WorkflowDetail({
  workflow,
  canWrite,
  canRun,
  canChat = true,
  canReadRuns = false,
  canReadStats = false,
  status,
  onRequestApproval,
  children,
}: {
  workflow: WorkflowRecord | WorkflowListItem;
  canWrite: boolean;
  canRun: boolean;
  canChat?: boolean;
  canReadRuns?: boolean;
  canReadStats?: boolean;
  status?: ReactNode;
  onRequestApproval?: (() => void) | undefined;
  children?: ReactNode;
}) {
  const { t, dateTime, locale } = useI18n();
  const navigate = useNavigate();
  const sheets = useOpenRunSheet();
  const id = workflow.id;
  const runs = useQuery({
    queryKey: ["workflow", id, "detail-runs"],
    queryFn: () =>
      apiCall("get", "/v1/executions", { query: { workflow_id: id, limit: DETAIL_RUNS } }),
  });
  const items = runs.data?.items ?? [];
  const finished = finishedRuns(items);
  const sampled = finished.slice(0, AVERAGE_RUNS);
  const steps = useQueries({
    queries: sampled.map((run) => ({
      queryKey: ["run", run.id, "steps"],
      queryFn: () => apiCall("get", "/v1/executions/{id}/steps", { path: { id: run.id } }),
    })),
  });
  const latest = finished.find((run) => runOutcomeOf(run) === "success");
  const latestDetail = useQuery({
    queryKey: ["run", latest?.id ?? "", "detail"],
    enabled: latest !== undefined,
    queryFn: () => apiCall("get", "/v1/executions/{id}", { path: { id: latest?.id ?? "" } }),
  });
  const versions = useQuery({
    queryKey: ["workflow", id, "versions", "chain"],
    queryFn: () =>
      apiCall("get", "/v1/workflows/{id}/history", { path: { id }, query: { limit: 8 } }),
  });
  const stats = useWorkflowRunStats(id, canReadStats);
  const bars = useMemo(
    () => runStatsByWorkflow(stats.data, new Date()).get(id)?.bars ?? [],
    [stats.data, id],
  );
  const stepLists = steps.map((query) => query.data?.items ?? []);
  const averages = stepAverages(stepLists);
  const chain = workflowChain(workflow, triggerLabel(workflow, t, LOCALE_TAGS[locale]), t);
  const diagram: FlowDiagramStep[] = chain.map((step) => {
    const effect = effectOf(step);
    return {
      ...step,
      effect: effect ? t(effect) : undefined,
      stat: step.id ? averages.get(step.id) : undefined,
    };
  });
  const resultPending =
    runs.isPending ||
    steps.some((query) => query.isPending) ||
    (latest !== undefined && latestDetail.isPending);
  const latestIndex = latest ? finished.indexOf(latest) : -1;
  const latestSteps = latestIndex >= 0 && latestIndex < AVERAGE_RUNS ? stepLists[latestIndex] : [];
  const result = latestResultValue({
    steps: latestSteps ?? [],
    markdown: latestDetail.data?.result_markdown ?? null,
  });
  const average = averageMs(finished.map(runDurationMs));
  const history: RunHistoryRun[] = finished.map((run) => {
    const duration = runDurationMs(run);
    return {
      ...compactHistoryRun(run, t),
      when: dateTime(run.started_at ?? run.created_at),
      duration: duration === null ? undefined : formatDuration(duration),
      onOpen: () => void navigate({ to: runHref(run.id) }),
    };
  });
  const versionList = (versions.data?.items ?? []).slice().reverse();
  const chat = useChatEntry(id, chatNewHref({ workflowId: id, references: [] }), canChat);
  const change = () => void navigate({ to: chat.href });
  const authority = authorityOf(workflow);
  const confirmed = confirmedRun(authority, workflow.current_version_id);
  const environment = runEnvironmentOf(authority, workflow.current_version_id);
  const configured = configuredEnvironmentOf(
    authority,
    workflow.current_version_id,
    workflow.schedule?.execution_mode,
  );
  return (
    <Page kind="workspace" scroll="page" testId="workflow-detail" header={null}>
      <DetailPage
        title={workflow.name}
        meta={
          workflow.description ? (
            <LeadText text={workflow.description} testId="workflow-description" />
          ) : undefined
        }
        onBack={() => void navigate({ to: "/workflows" })}
        backLabel={t("wfc.title")}
        aside={
          <DetailsPanel
            title={t("wfc.details")}
            className="rounded-panel border"
            sections={[
              {
                id: "category",
                title: t("wfc.category"),
                content: humanizeCategory(workflow.category, t("catalog.categoryOther")),
              },
              {
                id: "versions",
                title: t("wfc.versions"),
                content: <VersionChain versions={versionList} loading={versions.isPending} />,
              },
              {
                id: "environment",
                title: t("wfc.environment"),
                content: t(ENV_KEYS[configured === "prod" ? "prod" : "dev"]),
              },
              {
                id: "authority",
                title: t("wfc.authority"),
                content: <AuthorityLines environments={authority} />,
              },
            ]}
          />
        }
        actions={
          <>
            <RunWorkflowDialog
              workflowId={id}
              workflowName={workflow.name}
              liveEnvironment={environment}
              approvedVersion={confirmed?.version ?? null}
              approvedRun={confirmed ? { versionId: confirmed.versionId } : null}
              onRequestApproval={confirmed ? undefined : onRequestApproval}
              triggerLabel={t("wfc.run")}
              secondary={!confirmed}
              disabled={!canRun}
              openOnAnchor={WORKFLOW_RUN_ANCHOR}
            />
            {canChat ? (
              <Button
                data-testid="workflow-change"
                type="button"
                variant={confirmed ? "outline" : "default"}
                onClick={change}
              >
                {t("wfc.change")}
              </Button>
            ) : null}
            {canChat && chat.newChatHref ? (
              <Button
                data-testid="workflow-new-chat"
                type="button"
                variant="outline"
                onClick={() => void navigate({ to: chat.newChatHref ?? chat.href })}
              >
                {t("remedy.newChat")}
              </Button>
            ) : null}
            {canWrite ? (
              <Button
                data-testid="workflow-edit"
                type="button"
                variant="outline"
                onClick={() => void navigate({ to: `${workflowHref(id)}?edit=1` })}
              >
                {t("wfc.form")}
              </Button>
            ) : (
              <Button
                data-testid="workflow-all-steps"
                type="button"
                variant="outline"
                onClick={() => void navigate(routerTarget(workflowSectionHref(id, "build")))}
              >
                {t("wfc.allSteps")}
              </Button>
            )}
          </>
        }
      >
        {status}
        <section aria-label={t("wfc.flow")} className={SECTION}>
          <FlowDiagram steps={diagram} label={t("wfc.flow")} />
        </section>
        <div id={workflowSectionAnchor("history")} className="scroll-mt-4">
          <RunHistory
            history={bars}
            runs={history}
            total={runs.data?.total}
            average={average === null ? undefined : formatDuration(average)}
            onShowAll={canReadRuns ? () => sheets.all({ workflowId: id }) : undefined}
            loading={runs.isPending || (canReadStats && stats.isPending)}
            loadingLabel={t("platform.inProgress")}
          />
        </div>
        <section
          aria-label={t("wfc.result")}
          aria-busy={resultPending || undefined}
          className={SECTION}
        >
          {resultPending ? (
            <ResultSkeleton label={t("wfc.result")} />
          ) : result === null ? (
            <>
              <span className={RESULT_LABEL}>{t("wfc.result")}</span>
              <EmptyState inline title={t("wfc.noResult")} />
            </>
          ) : (
            <RunOutputView
              value={result}
              label={t("wfc.result")}
              executionId={latest?.id}
              testId="workflow-latest-result"
            />
          )}
        </section>
        {children}
      </DetailPage>
    </Page>
  );
}

export function WorkflowDetailSkeleton({
  testId = "workflow-detail-loading",
}: {
  testId?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Page kind="workspace" scroll="page" testId={testId} header={null}>
      <DetailPageSkeleton
        label={t("platform.inProgress")}
        onBack={() => void navigate({ to: "/workflows" })}
        backLabel={t("wfc.title")}
        actions={3}
        aside={<DetailAsideSkeleton sections={4} />}
      >
        <StatusStrip tone="info" line="" loading />
        <section className={SECTION}>
          <WorkflowFlowSkeleton />
        </section>
        <RunHistory history={[]} runs={[]} loading loadingLabel={t("platform.inProgress")} />
        <section className={SECTION}>
          <ResultSkeleton label={t("wfc.result")} />
        </section>
      </DetailPageSkeleton>
    </Page>
  );
}

function useSectionReveal() {
  const hash = useRouterState({ select: (router) => router.location.hash });
  const requested = workflowSectionFromHash(hash);
  useEffect(() => {
    if (!requested) return;
    const frame = requestAnimationFrame(() =>
      document
        .getElementById(workflowSectionAnchor(requested))
        ?.scrollIntoView({ block: "start", behavior: "smooth" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [requested]);
}

export function WorkflowDetailRoute({
  workflow,
  record,
  permissions,
}: {
  workflow: WorkflowRecord | WorkflowListItem;
  record: Record<string, unknown>;
  permissions: readonly string[];
}) {
  const { t } = useI18n();
  const id = workflow.id;
  const waitingSchedule = usePendingScheduleText(record);
  const summary = workflowSummary(record);
  const automation = useWorkflowAutomation(id, summary, permissions);
  const build = useBuildVersion(id, {
    ...summary,
    steps: workflowStepRecords(record),
    definition: workflowDefinition(record),
  });
  const steps = useWorkflowSteps({
    workflowId: id,
    versionId: build.versionId,
    steps: build.steps,
  });
  const canWrite = permissions.includes("workflow:write");
  const ids = useMemo(
    () => ({ current: summary.current_version_id, draft: summary.draft_version_id }),
    [summary.current_version_id, summary.draft_version_id],
  );
  useSectionReveal();
  const state = automation.state;
  return (
    <WorkflowDetail
      workflow={workflow}
      canWrite={canWrite}
      canRun={permissions.includes("workflow:run")}
      canChat={permissions.includes("conversation:write")}
      canReadRuns={permissions.includes("execution:read")}
      canReadStats={permissions.includes("stats:read")}
      onRequestApproval={canWrite ? automation.openGrant : undefined}
      status={
        <>
          <PendingScheduleNotice
            workflowId={id}
            record={record}
            canChat={permissions.includes("conversation:write")}
          />
          <WorkflowStatusBlock
            record={record}
            title={workflow.name}
            permissions={permissions}
            automation={automation}
            lastRun={steps.lastRun}
            views={steps.views}
            noSteps={!build.pending && build.steps.length === 0}
          />
        </>
      }
    >
      <WorkflowVersions
        workflowId={id}
        workflowName={workflow.name}
        ids={ids}
        access={{
          canRestore: permissions.includes("workflow:restore"),
          archived: record.lifecycle === "archived",
        }}
        onRestored={automation.refresh}
      />
      {permissions.includes("execution:read") ? (
        <ScheduleHistory
          subject={{ kind: "workflow", id }}
          scheduled={workflow.effective_trigger?.kind === "schedule"}
        />
      ) : null}
      {canWrite || permissions.includes("inbound_hook:read") ? (
        <div id={workflowSectionAnchor("use")} className="min-w-0 scroll-mt-4">
          <Section label={t("workflowPage.tab.use")} testId="workflow-detail-use">
            <WorkflowInvocation
              workflowId={id}
              workflowName={workflow.name}
              canWrite={canWrite}
              canChat={permissions.includes("conversation:write")}
              waitingSchedule={waitingSchedule}
              approvedEnvironment={state?.state === "approved" ? state.environment : null}
            />
          </Section>
        </div>
      ) : null}
    </WorkflowDetail>
  );
}
