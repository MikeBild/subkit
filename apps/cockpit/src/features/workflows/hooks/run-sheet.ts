import { useRouter } from "@tanstack/react-router";
import { absolute, runHref } from "@/app/links";
import { runsSheetSearch } from "@/features/runs";

export function useOpenRunSheet(): {
  run(runId: string): void;
  all(filter?: { workflowId?: string | null }): void;
  close(): void;
} {
  const router = useRouter();
  const sheet = (open: boolean, filter: { workflowId?: string | null } = {}) => {
    router.history.push(
      `${window.location.pathname}${runsSheetSearch(window.location.search, open, filter)}${window.location.hash}`,
    );
    router.history.flush();
  };
  return {
    run: (runId) => router.history.push(absolute(runHref(runId))),
    all: (filter) => sheet(true, filter),
    close: () => sheet(false),
  };
}
