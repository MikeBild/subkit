import { useNavigate } from "@tanstack/react-router";
import { Button } from "@ui/atoms/button";
import { EmptyState } from "@ui/molecules/empty-state";
import { Collection, type CollectionEntry } from "@ui/organisms/collection";
import { CollectionPage } from "@ui/templates/collection-page";
import { useMemo } from "react";
import { chatNewHref, taskHref } from "@/app/links";
import { Page } from "@/components/cockpit/patterns/page";
import { useUrlCollection } from "@/components/cockpit/use-url-collection";
import { ForbiddenState } from "@/components/failure-state";
import {
  type AgentRow,
  agentCategory,
  agentChain,
  agentCollectionConfig,
  agentReason,
  agentState,
  agentStateLabel,
  agentUses,
  taskRunBars,
  useAgentRunLists,
  useTasks,
} from "@/features/tasks";
import { flattenWorkflows, useWorkflowCollection } from "@/features/workflows";
import { LOCALE_TAGS } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

export function AgentsPage({ permissions }: { permissions: readonly string[] }) {
  if (!permissions.includes("task:read")) return <ForbiddenState />;
  return <Agents canReadWorkflows={permissions.includes("workflow:read")} />;
}

function Agents({ canReadWorkflows }: { canReadWorkflows: boolean }) {
  const { t, tn, dateTime, locale } = useI18n();
  const navigate = useNavigate();
  const tasks = useTasks("", true);
  const workflows = useWorkflowCollection(canReadWorkflows);
  const items = tasks.data?.items ?? [];
  const runs = useAgentRunLists(items.map((task) => task.id));
  const config = useMemo(() => agentCollectionConfig(t), [t]);
  const runData = runs.map((query) => query.data);
  const rows = useMemo(() => {
    const now = new Date();
    const names = new Map(
      flattenWorkflows(workflows.data?.pages).map((workflow) => [workflow.id, workflow.name]),
    );
    const byTask = new Map(
      runData.flatMap((page, index) => {
        const task = items[index];
        return task && page ? [[task.id, page.items] as const] : [];
      }),
    );
    return items.map(
      (task): AgentRow => ({
        id: task.id,
        task,
        title: task.name,
        category: agentCategory(task, t("catalog.categoryOther")),
        state: agentState(task),
        chain: agentChain(task, {
          t,
          localeTag: LOCALE_TAGS[locale],
          uses: agentUses(task, { workflows: names, web: t("agc.web") }),
        }),
        bars: taskRunBars(byTask.get(task.id) ?? [], now),
      }),
    );
  }, [items, runData, workflows.data, t, locale]);
  const model = useUrlCollection(rows, config);
  const open = (row: AgentRow) => void navigate({ to: taskHref(row.id) });
  const entry = (row: AgentRow): CollectionEntry => ({
    title: row.title,
    sub: row.category,
    chain: row.chain,
    bars: row.bars,
    meta: row.task.next_start_at ? dateTime(row.task.next_start_at) : undefined,
    state:
      row.state === "running"
        ? undefined
        : {
            label: t(agentStateLabel(row.task)),
            tone: row.state === "paused" ? "neutral" : "danger",
          },
    onOpen: () => open(row),
  });
  const needs = rows.filter((row) => row.state === "needs");
  return (
    <Page kind="workspace" scroll="page" testId="agents-page" header={null}>
      <CollectionPage
        title={t("agc.title")}
        count={tasks.data?.total ?? rows.length}
        primary={
          <Button
            data-testid="agents-new"
            type="button"
            onClick={() => void navigate({ to: chatNewHref() })}
          >
            {t("col.new")}
          </Button>
        }
      >
        {tasks.isError ? (
          <EmptyState
            inline
            title={t("col.loadFailed")}
            action={
              <Button
                data-testid="agents-retry"
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void tasks.refetch()}
              >
                {t("col.retry")}
              </Button>
            }
          />
        ) : (
          <Collection
            model={model}
            entry={entry}
            needs={{
              label: tn("col.needs", needs.length),
              items: needs.map((row) => ({
                id: row.id,
                title: row.title,
                reason: t(agentReason(row.task)),
                onOpen: () => open(row),
              })),
            }}
          />
        )}
      </CollectionPage>
    </Page>
  );
}
