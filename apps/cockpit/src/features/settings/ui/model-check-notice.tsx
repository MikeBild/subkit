import { Button } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import { MODEL_CHECK_SENTENCE, type ModelCheckFailure } from "../model/model-check";

export function ModelCheckNotice({
  failure,
  busy = false,
  onSwitch,
  onContinue,
  testId = "model-check",
}: {
  failure: ModelCheckFailure;
  busy?: boolean;
  onSwitch?(model: string): void;
  onContinue?(): void;
  testId?: string;
}) {
  const { t } = useI18n();
  const suggested = failure.suggestedModel;
  return (
    <div
      role="alert"
      className="grid gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
      data-testid={testId}
      data-code={failure.code}
    >
      <p className="font-medium text-destructive">{t(MODEL_CHECK_SENTENCE[failure.code])}</p>
      {failure.reason ? (
        <p className="break-words text-xs text-muted-foreground" data-testid={`${testId}-reason`}>
          {t("modelCheck.reason", { reason: failure.reason })}
        </p>
      ) : null}
      {suggested ? (
        <p className="text-sm" data-testid={`${testId}-suggestion`}>
          {t("modelCheck.suggestion", { model: suggested })}
          {failure.termsUrl ? (
            <>
              {" "}
              {t("modelCheck.terms", { model: suggested })}{" "}
              <a
                href={failure.termsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
                data-testid={`${testId}-terms`}
              >
                {t("modelCheck.termsLink")}
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {(suggested && onSwitch) || onContinue ? (
        <div className="flex flex-wrap gap-2">
          {suggested && onSwitch ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => onSwitch(suggested)}
              data-testid={`${testId}-switch`}
            >
              {t("modelCheck.switch", { model: suggested })}
            </Button>
          ) : null}
          {onContinue ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onContinue}
              data-testid={`${testId}-continue`}
            >
              {t("modelCheck.continue")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
