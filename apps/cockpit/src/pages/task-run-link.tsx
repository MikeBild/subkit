import { Navigate, useParams } from "@tanstack/react-router";
import { Skeleton } from "@ui/atoms/skeleton";
import { conversationHref } from "@/app/links";
import { DataState, DetailPage } from "@/components/cockpit/patterns";
import { useTaskRun } from "@/features/tasks";
import { useI18n } from "@/lib/i18n-context";

export function taskRunTarget(run: { conversation_id: string | null; task_id: string }): string {
  return run.conversation_id
    ? conversationHref(run.conversation_id)
    : `/tasks/${encodeURIComponent(run.task_id)}`;
}

export function TaskRunLinkPage() {
  const { t } = useI18n();
  const { runId } = useParams({ strict: false }) as { runId: string };
  const run = useTaskRun(runId, true);
  if (run.data) return <Navigate to={taskRunTarget(run.data)} replace />;
  return (
    <DetailPage
      testId="task-run-link"
      back={{ to: "/tasks", label: t("nav.tasks") }}
      title={t("taskRunLink.title")}
    >
      {run.isError ? (
        <DataState
          state="error"
          line={t("taskRunLink.failed")}
          error={run.error}
          onRetry={() => void run.refetch()}
          testId="task-run-link-state"
        />
      ) : (
        <DataState
          state="loading"
          line={t("taskRunLink.loading")}
          skeleton={<Skeleton className="h-56 w-full rounded-lg" />}
          testId="task-run-link-state"
        />
      )}
    </DetailPage>
  );
}
