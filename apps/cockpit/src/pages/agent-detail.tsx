import { useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { Button } from "@ui/atoms/button";
import { Pill } from "@ui/atoms/pill";
import { FlowDiagram, type FlowDiagramStep } from "@ui/organisms/flow-diagram";
import { RunHistory, type RunHistoryRun } from "@ui/organisms/run-history";
import { DetailPage, DetailPageSkeleton } from "@ui/templates/detail-page";
import { useState } from "react";
import { useDisplayTimeZone } from "@/app/display-time-zone";
import { recordHref, taskHref } from "@/app/links";
import { LeadText } from "@/components/cockpit/patterns";
import { Page } from "@/components/cockpit/patterns/page";
import { ForbiddenState } from "@/components/failure-state";
import { answerableRun, TaskNeedsYou } from "@/features/chat";
import { GrantTaskAuthority } from "@/features/grants";
import { useSkills } from "@/features/knowledge";
import {
  agentStatus,
  agentTrigger,
  agentUses,
  failureReason,
  TaskPage,
  type TaskView,
  taskRunBars,
  taskRunContinueHref,
  taskRunOutcome,
  useTask,
  useTaskRuns,
} from "@/features/tasks";
import {
  flattenWorkflows,
  useWorkflowCollection,
  WorkflowFlowSkeleton,
} from "@/features/workflows";
import { LOCALE_TAGS } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

function taskAnswer(task: TaskView) {
  const run = answerableRun(task.latest_run);
  return run ? (
    <TaskNeedsYou
      conversationId={run.conversation_id}
      deadlineAt={run.deadline_at}
      nextStartAt={task.next_start_at}
    />
  ) : null;
}

export function AgentRoute({ permissions }: { permissions: readonly string[] }) {
  const id = useParams({ strict: false, select: (params) => params.resourceId ?? "" });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  if (search !== "") return <TaskPage permissions={permissions} renderAnswer={taskAnswer} />;
  return <AgentDetailPage id={id} permissions={permissions} />;
}

export function AgentDetailPage({
  id,
  permissions,
}: {
  id: string;
  permissions: readonly string[];
}) {
  const task = useTask(id, permissions.includes("task:read"));
  if (!permissions.includes("task:read")) return <ForbiddenState />;
  if (task.isPending) return <AgentDetailSkeleton canWrite={permissions.includes("task:write")} />;
  if (!task.data) return null;
  return <AgentDetail task={task.data} permissions={permissions} />;
}

function AgentDetailSkeleton({ canWrite }: { canWrite: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Page kind="workspace" scroll="page" testId="agent-detail-loading" header={null}>
      <DetailPageSkeleton
        label={t("platform.inProgress")}
        onBack={() => void navigate({ to: "/tasks" })}
        backLabel={t("agc.title")}
        actions={canWrite ? 2 : 1}
      >
        <WorkflowFlowSkeleton steps={4} />
        <RunHistory history={[]} runs={[]} loading loadingLabel={t("platform.inProgress")} />
      </DetailPageSkeleton>
    </Page>
  );
}

function AgentDetail({ task, permissions }: { task: TaskView; permissions: readonly string[] }) {
  const { t, dateTime, locale } = useI18n();
  const timeZone = useDisplayTimeZone();
  const navigate = useNavigate();
  const [granting, setGranting] = useState(false);
  const runs = useTaskRuns(task.id, true);
  const workflows = useWorkflowCollection(permissions.includes("workflow:read"));
  const names = new Map(
    flattenWorkflows(workflows.data?.pages).map((workflow) => [workflow.id, workflow.name]),
  );
  const skillList = useSkills();
  const skills = new Map<string, string>(
    (skillList.data?.items ?? []).flatMap((skill) =>
      skill.slug ? [[skill.slug, skill.title] as const] : [],
    ),
  );
  const uses = agentUses(task, { workflows: names, web: t("agc.web"), skills });
  const status = agentStatus(task);
  const list = runs.data?.items ?? [];
  const words = { t, time: (at: string) => dateTime(at) };
  const discuss = () => {
    const failed = list.find((run) => taskRunOutcome(run.state) === "fail") ?? list[0];
    void navigate({
      to: failed
        ? taskRunContinueHref(task, failed, words)
        : taskRunContinueHref(task, { id: task.id, created_at: task.updated_at }, words),
    });
  };
  const steps: FlowDiagramStep[] = [
    { label: agentTrigger(task, t, LOCALE_TAGS[locale], timeZone), role: "trigger" },
    { label: task.done_when, role: "agent", kind: "agent" },
    ...(uses.length > 0
      ? [
          {
            label: t("agc.uses"),
            role: "read" as const,
            kind: "plug" as const,
            uses: uses.map((label) => ({ label })),
          },
        ]
      : []),
    { label: t("agc.inbox"), detail: t("agc.result"), role: "write", kind: "inbox" },
  ];
  const noteFor = (run: (typeof list)[number]) => {
    const key = failureReason(run);
    return key ? t(key) : undefined;
  };
  const history: RunHistoryRun[] = list.flatMap((run) => {
    const outcome = taskRunOutcome(run.state);
    if (!outcome) return [];
    return [
      {
        id: run.id,
        when: dateTime(run.created_at),
        outcome,
        note: noteFor(run),
        action:
          outcome === "fail" ? (
            <Button
              data-testid="agent-run-continue"
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void navigate({ to: taskRunContinueHref(task, run, words) })}
            >
              {t("agc.discuss")}
            </Button>
          ) : undefined,
      },
    ];
  });
  const canGrant = permissions.includes("task:grant");
  return (
    <Page kind="workspace" scroll="page" testId="agent-detail" header={null}>
      <DetailPage
        title={task.name}
        meta={<LeadText text={task.goal} testId="agent-goal" />}
        onBack={() => void navigate({ to: "/tasks" })}
        backLabel={t("agc.title")}
        actions={
          <>
            <Button data-testid="agent-discuss" type="button" variant="outline" onClick={discuss}>
              {t("agc.discuss")}
            </Button>
            {permissions.includes("task:write") ? (
              <Button
                data-testid="agent-edit"
                type="button"
                variant="outline"
                onClick={() => void navigate({ to: `${taskHref(task.id)}?edit=1` })}
              >
                {t("agc.form")}
              </Button>
            ) : null}
          </>
        }
        aside={
          task.bindings.workflow_ids.length === 0 ? undefined : (
            <section aria-label={t("agc.workflows")} className="flex flex-col gap-2">
              <span className="text-sm font-semibold">{t("agc.workflows")}</span>
              <ul className="flex flex-col gap-1 text-sm">
                {task.bindings.workflow_ids.map((workflowId) => (
                  <li key={workflowId}>
                    <button
                      data-testid="agent-workflow-link"
                      type="button"
                      className="text-left hover:underline"
                      onClick={() => void navigate({ to: recordHref("workflows", workflowId) })}
                    >
                      {names.get(workflowId) ?? workflowId}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        }
      >
        <FlowDiagram steps={steps} label={t("wfc.flow")} />
        {task.bindings.workflow_ids.length === 0 ? (
          <p className="text-sm" data-testid="agent-workflows-none">
            <span className="font-semibold">{t("agc.workflows")}</span>{" "}
            <span className="text-muted-foreground">{t("col.group.none")}</span>
          </p>
        ) : null}
        <RunHistory
          history={taskRunBars(list, new Date())}
          runs={history}
          loading={runs.isPending}
          loadingLabel={t("platform.inProgress")}
          status={
            task.grant_live ? (
              <Pill tone="success">{t("agc.allowed")}</Pill>
            ) : (
              <>
                <span className="text-sm font-semibold">{t("agc.allowAsk")}</span>
                <Button
                  data-testid="agent-grant"
                  type="button"
                  size="sm"
                  disabled={!canGrant || status.kind === "paused"}
                  onClick={() => setGranting(true)}
                >
                  {t("agc.allow")}
                </Button>
              </>
            )
          }
        />
      </DetailPage>
      {canGrant ? (
        <GrantTaskAuthority taskId={task.id} open={granting} onOpenChange={setGranting} />
      ) : null}
    </Page>
  );
}
