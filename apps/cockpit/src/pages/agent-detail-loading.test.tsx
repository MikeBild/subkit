import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { de as uiDe } from "@ui/i18n/de";
import type { ReactElement } from "react";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import { taskKeys } from "@/features/tasks";
import { run, TASK_ID, task } from "@/features/tasks/model/tasks-fixtures";
import { translate } from "@/lib/i18n";
import { AgentDetailPage } from "@/pages/agent-detail";

const ALL = ["task:read", "task:write", "task:run", "task:grant", "task_run:read", "workflow:read"];
const SESSION = {
  principal: { id: "viewer" },
  permissions: ALL,
  tenant: { id: "5eed0001-0000-4000-8000-000000000001", timezone: "Europe/Berlin" },
} as unknown as Bootstrap;
const t = (key: Parameters<typeof translate>[1]) => translate("de", key);

function cache(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
}

const showList = (element: ReactElement, client: QueryClient) =>
  renderInRouter(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={SESSION}>{element}</SessionContext.Provider>
    </QueryClientProvider>,
    "de",
  );

describe("agent detail while loading", () => {
  test("a pending agent shows the detail layout as a skeleton, not a blank page", async () => {
    const markup = await showList(<AgentDetailPage id={TASK_ID} permissions={ALL} />, cache());
    expect(markup).toContain('data-testid="agent-detail-loading"');
    expect(markup).toContain('data-slot="detail-page-skeleton"');
    expect(markup).toContain('data-slot="flow-diagram-skeleton"');
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain(t("agc.title"));
    expect(markup).not.toContain(uiDe.runs.empty);
  });

  test("pending runs keep the run history figures as placeholders, never 0 or no runs", async () => {
    const client = cache();
    const item = task({ grant_live: true });
    client.setQueryData(["task", item.id], item);
    const markup = await showList(<AgentDetailPage id={item.id} permissions={ALL} />, client);
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).not.toContain(uiDe.runs.empty);
    expect(markup).not.toMatch(/tabular-nums">0</);
  });
});

describe("agent detail with runs", () => {
  test("a run that is still open is listed with its state and is not counted as a success", async () => {
    const client = cache();
    const item = task({ grant_live: true });
    client.setQueryData(["task", item.id], item);
    client.setQueryData(taskKeys.runs(item.id), {
      items: [
        run({ id: "a", state: "result_ready" }),
        run({ id: "b", state: "sleeping" }),
        run({ id: "c", state: "completed" }),
        run({ id: "d", state: "failed" }),
      ],
    });
    const markup = await showList(<AgentDetailPage id={item.id} permissions={ALL} />, client);
    expect(markup).toContain(t("tasks.state.result_ready"));
    expect(markup).toContain(t("tasks.state.sleeping"));
    expect(markup).toContain(">4</span>");
    expect(markup).toContain(">50 %</span>");
  });
});
