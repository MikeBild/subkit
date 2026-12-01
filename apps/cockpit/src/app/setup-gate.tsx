import type { ReactNode } from "react";
import { useSetup } from "@/api/setup";
import { About, setupOffered } from "@/features/setup";
import { useI18n } from "@/lib/i18n-context";
import { useSession } from "./session";
import { AppToaster } from "./toaster";

export function SetupGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const requested = new URLSearchParams(window.location.search).get("setup") === "1";
  const offered = setupOffered(useSession().permissions);
  const setup = useSetup(requested && offered);
  if (!requested || !offered || setup.isError) return children;
  function close() {
    const target = new URL(window.location.href);
    target.searchParams.delete("setup");
    window.location.replace(target.href);
  }
  if (setup.data)
    return (
      <>
        <About setup={setup.data} onDone={close} onLater={close} />
        <AppToaster />
      </>
    );
  return (
    <div
      className="min-h-full bg-background"
      role="status"
      aria-busy="true"
      aria-label={t("common.loading")}
      data-testid="setup-checking"
    />
  );
}
