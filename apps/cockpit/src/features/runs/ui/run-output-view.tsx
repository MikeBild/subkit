import type { FieldTitles } from "@catalog/catalog/record.ts";
import { ResultViewer } from "@catalog/react/ResultView.tsx";
import { VaultRevealProvider } from "@catalog/react/VaultItemView.tsx";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@ui/atoms/button";
import { apiCall } from "@/api/call";
import { ApiError } from "@/api/client";
import { revealVault } from "@/features/vault";
import { useI18n } from "@/lib/i18n-context";
import { isSealedResult, runResultPayload } from "../model/run-result";

function ResultView({
  value,
  label,
  heading,
  compact,
  fieldTitles,
  testId,
}: {
  value: unknown;
  label: string;
  heading?: "h2" | "h3" | undefined;
  compact: boolean;
  fieldTitles?: FieldTitles | undefined;
  testId: string;
}) {
  const payload = runResultPayload(value);
  if (!payload) return null;
  return (
    <div data-testid={testId} className="min-w-0">
      <VaultRevealProvider value={revealVault}>
        <ResultViewer
          payload={payload}
          label={label}
          heading={heading}
          compact={compact}
          fieldTitles={fieldTitles}
        />
      </VaultRevealProvider>
    </div>
  );
}

export function SealedResult({
  executionId,
  label,
  heading,
  compact = false,
  fieldTitles,
  testId,
}: {
  executionId?: string | undefined;
  label: string;
  heading?: "h2" | "h3" | undefined;
  compact?: boolean | undefined;
  fieldTitles?: FieldTitles | undefined;
  testId: string;
}) {
  const { t } = useI18n();
  const reveal = useMutation({
    mutationFn: (id: string) =>
      apiCall("get", "/v1/executions/{id}/result", { path: { id } }).then(
        (body) => (body as { result?: unknown }).result ?? null,
      ),
  });
  if (reveal.isSuccess)
    return (
      <ResultView
        value={reveal.data}
        label={label}
        heading={heading}
        compact={compact}
        fieldTitles={fieldTitles}
        testId={testId}
      />
    );
  const denied = reveal.error instanceof ApiError && reveal.error.status === 403;
  return (
    <div data-testid={testId} data-sealed="true" className="flex min-w-0 flex-col gap-2">
      <p className="text-sm text-muted-foreground">{t("runs.result.sealed")}</p>
      {executionId && !denied ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={reveal.isPending}
          onClick={() => reveal.mutate(executionId)}
          data-testid={`${testId}-reveal`}
        >
          {t("runs.result.reveal")}
        </Button>
      ) : null}
      {reveal.isError ? (
        <p role="alert" className="text-sm text-destructive-ink">
          {t(denied ? "runs.result.revealDenied" : "runs.result.revealFailed")}
        </p>
      ) : null}
    </div>
  );
}

export function RunOutputView({
  value,
  label,
  heading,
  compact = false,
  fieldTitles,
  executionId,
  testId,
}: {
  value: unknown;
  label: string;
  heading?: "h2" | "h3" | undefined;
  compact?: boolean | undefined;
  fieldTitles?: FieldTitles | undefined;
  executionId?: string | undefined;
  testId: string;
}) {
  if (isSealedResult(value))
    return (
      <SealedResult
        executionId={executionId}
        label={label}
        heading={heading}
        compact={compact}
        fieldTitles={fieldTitles}
        testId={testId}
      />
    );
  return (
    <ResultView
      value={value}
      label={label}
      heading={heading}
      compact={compact}
      fieldTitles={fieldTitles}
      testId={testId}
    />
  );
}
