import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import { task } from "@/features/tasks/model/tasks-fixtures";
import { TasksPage } from "@/features/tasks/ui/tasks-list";

const PERMISSIONS = ["task:read", "task:write"];

test("task category chips sit under the search like on Workflows and Connectors", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(["tasks", "list", ""], {
    items: [
      task({ id: "c-1", name: "Rechnungen", category: "finance", latest_run: null }),
      task({ id: "c-2", name: "Belege", category: "finance", latest_run: null }),
      task({ id: "c-3", name: "Tests", category: "qa", latest_run: null }),
    ],
    total: 3,
  });
  const session = { principal: { id: "viewer" }, permissions: PERMISSIONS } as unknown as Bootstrap;
  const markup = await renderInRouter(
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={client}>
        <TasksPage permissions={PERMISSIONS} />
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
  for (const chip of ["all", "finance", "qa"])
    expect(markup).toContain(`data-testid="tasks-category-chips-${chip}"`);
  expect(markup).toContain(">QA<");
  for (const words of ["Aufgabe erstellen", "3 Aufgaben", "Aufgaben durchsuchen"])
    expect(markup).toContain(words);
  expect(markup).toContain('data-testid="page-help"');
});
