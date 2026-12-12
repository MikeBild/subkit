import { errorCatalog } from "@shared/error-catalog.ts";
import { UiProvider } from "@ui/lib/ui-context";
import { Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { ActionFailureHost, RemedyLinksProvider } from "@/components/cockpit/patterns";
import { chatReachable, openSupport } from "@/features/chat";
import { openFeedback } from "@/features/feedback";
import { useI18n } from "@/lib/i18n-context";
import { connectivity } from "./connectivity";
import { failureRemedyHref } from "./failure-remedy-links";

const DIALOG_NOTICE = <ActionFailureHost className="mt-2" />;

export function reportProblem(text: string): void {
  const reachable = chatReachable(
    connectivity.get(),
    typeof navigator === "undefined" || navigator.onLine,
  );
  void import("./router").then(
    ({ router }) => {
      if (!reachable || router.state.matches.length === 0) {
        openFeedback({ kind: "bug", ...(text ? { text } : {}) });
        return;
      }
      openSupport({ problem: text });
      if (!router.state.location.pathname.startsWith("/chat"))
        void router.navigate({ to: "/chat" });
    },
    () => openFeedback({ kind: "bug", ...(text ? { text } : {}) }),
  );
}

export function CockpitUiProvider({ children }: { children: ReactNode }) {
  const { locale, dateTime } = useI18n();
  return (
    <UiProvider
      lang={locale === "de" ? "de" : "en"}
      fmt={dateTime}
      server={typeof window === "undefined" ? undefined : window.location.origin}
      onReport={reportProblem}
      mark={Workflow}
      appName="SubKit"
      dialogNotice={DIALOG_NOTICE}
      errors={errorCatalog(locale === "de" ? "de" : "en")}
    >
      <RemedyLinksProvider href={failureRemedyHref}>{children}</RemedyLinksProvider>
    </UiProvider>
  );
}
