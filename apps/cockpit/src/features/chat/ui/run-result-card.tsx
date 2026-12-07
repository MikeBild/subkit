import type { FieldTitles } from "@catalog/catalog/record.ts";
import { fromExecution } from "@ui/lib/status-vocabulary";
import { useDisplayTimeZone } from "@/app/display-time-zone";
import { Button } from "@/components/cockpit/patterns";
import { runResultMarkdown } from "@/features/operations";
import {
  CompactResult,
  environmentLabelKey,
  formatRunDuration,
  RunLink,
  RunMetaLine,
  RunRecordButtons,
  RunResultPanel,
  runDurationMs,
  useOutputTitles,
} from "@/features/runs";
import { useI18n } from "@/lib/i18n-context";
import { useChatRunResult } from "../hooks/run-result";

function workflowIdOf(detail: unknown): string | null {
  if (!detail || typeof detail !== "object") return null;
  const id = (detail as { workflow_id?: unknown }).workflow_id;
  return typeof id === "string" && id ? id : null;
}

interface RunDetailLike {
  status?: unknown;
  execution_environment?: unknown;
  workflow_name?: unknown;
  started_at?: string | null;
  finished_at?: string | null;
}

export function ChatRunResultView({
  executionId,
  detail,
  output = null,
  testId,
  timeZone,
  fieldTitles,
  onFix,
}: {
  executionId: string;
  detail: unknown;
  output?: string | null;
  testId: string;
  timeZone: string;
  fieldTitles?: FieldTitles | undefined;
  onFix?: (() => void) | undefined;
}) {
  const { t, locale } = useI18n();
  if (detail === null || typeof detail !== "object") return null;
  const run = detail as RunDetailLike;
  const status = typeof run.status === "string" ? run.status : "unknown";
  const state = fromExecution(status) ?? "stopped";
  const environment = environmentLabelKey(run.execution_environment);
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
          state={state}
          startedAt={run.started_at}
          parts={[
            ms === null ? null : formatRunDuration(locale, ms),
            environment ? t(environment) : null,
          ]}
          timeZone={timeZone}
          testId={`${testId}-meta`}
        />
      }
    >
      {value ? (
        <CompactResult value={value} fieldTitles={fieldTitles} testId={`${testId}-output`} />
      ) : null}
      <RunRecordButtons detail={detail} testId={testId} />
      <div className="flex flex-wrap items-center gap-3">
        {state === "failed" && onFix ? (
          <Button type="button" size="sm" data-testid={`${testId}-fix`} onClick={onFix}>
            {t("remedy.chat")}
          </Button>
        ) : null}
        <RunLink executionId={executionId} testId={`${testId}-run`} />
      </div>
    </RunResultPanel>
  );
}

export function ChatRunResultCard({
  executionId,
  testId,
  onFix,
}: {
  executionId: string;
  testId: string;
  onFix?: (() => void) | undefined;
}) {
  const result = useChatRunResult(executionId);
  const timeZone = useDisplayTimeZone();
  const fieldTitles = useOutputTitles(workflowIdOf(result?.detail));
  if (!result) return null;
  return (
    <ChatRunResultView
      executionId={executionId}
      detail={result.detail}
      output={result.output}
      testId={testId}
      timeZone={timeZone}
      fieldTitles={fieldTitles}
      onFix={onFix}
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
