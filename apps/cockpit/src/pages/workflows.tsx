import { useNavigate } from "@tanstack/react-router";
import { Button } from "@ui/atoms/button";
import { EmptyState } from "@ui/molecules/empty-state";
import type { CollectionEntry } from "@ui/organisms/collection";
import { Collection } from "@ui/organisms/collection";
import { CollectionPage } from "@ui/templates/collection-page";
import { useMemo } from "react";
import { chatNewHref, recordHref } from "@/app/links";
import { Page } from "@/components/cockpit/patterns/page";
import { useUrlCollection } from "@/components/cockpit/use-url-collection";
import { ForbiddenState } from "@/components/failure-state";
import {
  flattenWorkflows,
  needsReason,
  runStatsByWorkflow,
  useOpenRunSheet,
  useWorkflowCollection,
  useWorkflowRunStats,
  type WorkflowRow,
  workflowCollectionConfig,
  workflowRow,
  workflowServerCounts,
} from "@/features/workflows";
import { LOCALE_TAGS } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

export function WorkflowsPage({ permissions }: { permissions: readonly string[] }) {
  if (!permissions.includes("workflow:read")) return <ForbiddenState />;
  return <Workflows canReadRuns={permissions.includes("execution:read")} />;
}

function Workflows({ canReadRuns }: { canReadRuns: boolean }) {
  const { t, tn, dateTime, locale } = useI18n();
  const tag = LOCALE_TAGS[locale];
  const navigate = useNavigate();
  const sheets = useOpenRunSheet();
  const list = useWorkflowCollection(true);
  const stats = useWorkflowRunStats(null, true);
  const config = useMemo(() => workflowCollectionConfig(t), [t]);
  const rows = useMemo(() => {
    const now = new Date();
    const byWorkflow = runStatsByWorkflow(stats.data, now);
    return flattenWorkflows(list.data?.pages).map((item) =>
      workflowRow(item, { t, localeTag: tag, stats: byWorkflow.get(item.id), now }),
    );
  }, [list.data, stats.data, t, tag]);
  const server = list.hasNextPage ? workflowServerCounts(list.data?.pages[0]) : undefined;
  const model = useUrlCollection(rows, config, { server });
  const open = (row: WorkflowRow) => void navigate({ to: recordHref("workflows", row.id) });
  const total = list.data?.pages[0]?.total;
  const entry = (row: WorkflowRow): CollectionEntry => ({
    title: row.title,
    sub: row.category,
    chain: row.chain,
    bars: row.bars,
    meta: row.item.last_executed_at
      ? dateTime(row.item.last_executed_at)
      : row.state === "off"
        ? t("col.onDemand")
        : (row.chain[0]?.label ?? t("col.onDemand")),
    state:
      row.state === "needs"
        ? { label: t("col.failed"), tone: "danger" }
        : row.state === "off"
          ? { label: t("wfc.state.off"), tone: "neutral" }
          : undefined,
    onOpen: () => open(row),
  });
  const needs = rows.filter((row) => row.state === "needs");
  return (
    <Page kind="workspace" scroll="page" testId="workflows-page" header={null}>
      <CollectionPage
        title={t("wfc.title")}
        count={total ?? rows.length}
        primary={
          <>
            {canReadRuns ? (
              <Button
                data-testid="workflows-runs-all"
                type="button"
                variant="outline"
                onClick={() => sheets.all()}
              >
                {t("runs.all")}
              </Button>
            ) : null}
            <Button
              data-testid="workflows-new"
              type="button"
              onClick={() => void navigate({ to: chatNewHref() })}
            >
              {t("col.new")}
            </Button>
          </>
        }
      >
        {list.isError ? (
          <EmptyState
            inline
            title={t("col.loadFailed")}
            action={
              <Button
                data-testid="workflows-retry"
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void list.refetch()}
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
              items: needs.map((row) => {
                const reason = needsReason(row.item);
                return {
                  id: row.id,
                  title: row.title,
                  reason: reason ? t(reason) : t("col.failed"),
                  onOpen: () => open(row),
                };
              }),
            }}
            footerExtra={t("col.newestFirst")}
            loadMore={
              list.hasNextPage
                ? { pending: list.isFetchingNextPage, onLoad: () => void list.fetchNextPage() }
                : undefined
            }
          />
        )}
      </CollectionPage>
    </Page>
  );
}
