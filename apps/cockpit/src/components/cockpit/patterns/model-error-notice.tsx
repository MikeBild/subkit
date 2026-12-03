import { ErrorNotice } from "@ui/molecules/error-notice";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n-context";
import { type ModelFailureCause, modelFailureText } from "@/lib/model-failure";

export function ModelErrorNotice({
  cause,
  code,
  detail,
  actions,
  testId,
}: {
  cause: ModelFailureCause;
  code: string;
  detail?: string | null | undefined;
  actions?: ReactNode;
  testId?: string | undefined;
}) {
  const { t, dateTime } = useI18n();
  const text = modelFailureText(cause, t, (iso) => dateTime(iso));
  return (
    <ErrorNotice
      kind={code}
      tone={cause.kind === "provider_rate_limited" ? "warning" : "danger"}
      title={
        <span data-testid={testId ? `${testId}-cause` : undefined} data-model-failure={cause.kind}>
          {text.sentence}
        </span>
      }
      body={[text.next, detail].filter(Boolean).join(" ")}
      actions={actions}
      technical={false}
      testId={testId}
    />
  );
}
