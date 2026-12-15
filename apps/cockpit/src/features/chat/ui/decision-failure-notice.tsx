import { ErrorNotice } from "@ui/molecules/error-notice";
import { loginHref } from "@/app/login-href";
import { Button } from "@/components/cockpit/patterns";
import { useI18n } from "@/lib/i18n-context";
import type { DecisionFailure } from "../model/decision-failure";

export function DecisionFailureNotice({
  failure,
  testId,
  location,
}: {
  failure: DecisionFailure;
  testId?: string | undefined;
  location?: Pick<Location, "pathname" | "search"> | undefined;
}) {
  const { t } = useI18n();
  if (failure === "sign_in")
    return (
      <ErrorNotice
        kind="unknown"
        technical={false}
        title={t("chat.decision.signInTitle")}
        body={t("chat.decision.signInBody")}
        testId={testId}
        actions={
          <Button asChild>
            <a
              href={loginHref(location)}
              data-testid={testId ? `${testId}-sign-in` : "decision-sign-in"}
            >
              {t("chat.decision.signIn")}
            </a>
          </Button>
        }
      />
    );
  return (
    <ErrorNotice
      kind="unknown"
      technical={false}
      title={t("chat.decision.failed")}
      body={t("chat.decision.failedBody")}
      testId={testId}
    />
  );
}
