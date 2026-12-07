import { fromExecution } from "@ui/lib/status-vocabulary";
import { runResultMarkdown } from "@/features/operations";
import {
  CompactResult,
  formatRunDuration,
  RunLink,
  RunMetaLine,
  RunRecordButtons,
  RunResultPanel,
  runDurationMs,
} from "@/features/runs";
import { useI18n } from "@/lib/i18n-context";
import { useChatRunResult } from "../hooks/run-result";

interface RunDetailLike {
  status?: unknown;
  workflow_name?: unknown;
  started_at?: string | null;
  finished_at?: string | null;
}

export function ChatRunResultView({
  executionId,
  detail,
  output = null,
  testId,
}: {
  executionId: string;
  detail: unknown;
  output?: string | null;
  testId: string;
}) {
  const { t, locale } = useI18n();
  if (detail === null || typeof detail !== "object") return null;
  const run = detail as RunDetailLike;
  const status = typeof run.status === "string" ? run.status : "unknown";
  const ms = runDurationMs({
    started_at: run.started_at ?? null,
    finished_at: run.finished_at ?? null,
  });
  const report = runResultMarkdown(detail);
  const value =
    output ??
    (report ? { mime: "text/markdown", data: report.text, truncated: report.truncated } : null);
  const name =
    typeof run.workflow_name === "string" && run.workflow_name.trim()
      ? run.workflow_name
      : t("runs.result.heading");
  return (
    <RunResultPanel
      testId={testId}
      title={name}
      line={
        <RunMetaLine
          state={fromExecution(status) ?? "stopped"}
          startedAt={run.started_at}
          parts={[ms === null ? null : formatRunDuration(locale, ms)]}
          testId={`${testId}-meta`}
        />
      }
    >
      {value ? <CompactResult value={value} testId={`${testId}-output`} /> : null}
      <RunRecordButtons detail={detail} testId={testId} />
      <RunLink executionId={executionId} testId={`${testId}-run`} />
    </RunResultPanel>
  );
}

export function ChatRunResultCard({
  executionId,
  testId,
}: {
  executionId: string;
  testId: string;
}) {
  const result = useChatRunResult(executionId);
  if (!result) return null;
  return (
    <ChatRunResultView
      executionId={executionId}
      detail={result.detail}
      output={result.output}
      testId={testId}
    />
  );
}

export function ChatPreviewResultView({
  output,
  executionId,
  testId,
}: {
  output: unknown;
  executionId: string | null;
  testId: string;
}) {
  const { t } = useI18n();
  return (
    <RunResultPanel
      testId={testId}
      title={t("runs.result.preview")}
      line={
        <span className="text-sm text-muted-foreground" data-testid={`${testId}-line`}>
          {t("runs.result.previewLine")}
        </span>
      }
    >
      <CompactResult value={output} testId={`${testId}-output`} />
      {executionId ? <RunLink executionId={executionId} testId={`${testId}-run`} /> : null}
    </RunResultPanel>
  );
}
