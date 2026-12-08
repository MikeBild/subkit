import { describe, expect, setSystemTime, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import { latestRun, run, TASK_ID, task } from "@/features/tasks/model/tasks-fixtures";
import type { TaskRun, TaskView } from "@/features/tasks/model/tasks-model";
import { translate } from "@/lib/i18n";
import { AgentsPage } from "@/pages/agents";

const ALL = ["task:read", "task_run:read", "workflow:read"];

function cache(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
}

const SESSION = {
  principal: { id: "viewer" },
  permissions: ALL,
  tenant: { id: "5eed0001-0000-4000-8000-000000000001", timezone: "Europe/Berlin" },
} as unknown as Bootstrap;

const showList = (element: ReactElement, client: QueryClient, locale: "de" | "en" = "de") =>
  renderInRouter(
    <QueryClientProvider client={client}>
      <SessionContext.Provider value={SESSION}>{element}</SessionContext.Provider>
    </QueryClientProvider>,
    locale,
  );

const count = (markup: string, needle: string) => markup.split(needle).length - 1;

function listed(rows: { task: TaskView; run: TaskRun | null }[], total = rows.length): QueryClient {
  const client = cache();
  client.setQueryData(["tasks", "list", ""], {
    items: rows.map((row) => ({ ...row.task, latest_run: latestRun(row.run) })),
    total,
  });
  for (const row of rows)
    client.setQueryData(["task-runs", row.task.id, "list", "bars"], { items: [], total: 0 });
  return client;
}

const t = (key: Parameters<typeof translate>[1], values?: Record<string, string>) =>
  translate("de", key, values);

describe("agents collection", () => {
  const rows = [
    { task: task(), run: run({ state: "failed" }) },
    {
      task: task({ id: "t-2", name: "Wochenzahlen", schedule_cron: "0 8 * * 1" }),
      run: run({ state: "completed" }),
    },
    {
      task: task({ id: "t-3", name: "Preise beobachten", paused_at: "2026-11-18T08:00:00Z" }),
      run: null,
    },
  ];

  test("shows each agent as a tile with its chain, bars and the reason on its state pill", async () => {
    const now = new Date("2026-12-05T10:00:00.000Z");
    setSystemTime(now);
    const client = listed(rows);
    client.setQueryData(["task-runs", TASK_ID, "list", "bars"], {
      items: [run({ state: "failed", created_at: now.toISOString() })],
      total: 1,
    });
    const markup = await showList(<AgentsPage permissions={ALL} />, client).finally(() =>
      setSystemTime(),
    );
    expect(count(markup, "<h1")).toBe(1);
    expect(markup).toContain("Agenten");
    expect(count(markup, 'data-slot="flow-chain"')).toBe(3);
    expect(count(markup, 'data-slot="run-bars"')).toBe(3);
    expect(markup).not.toContain('data-slot="needs-strip"');
    expect(markup).toContain(t("agc.reason.grant"));
    expect(markup).toContain("letzter Run fehlgeschlagen");
    expect(markup).toContain("Pausiert");
    expect(markup).toContain("+ Neu");
  });

  test("filter chips show states with agents, hide empty ones and never load without permission", async () => {
    const markup = await showList(<AgentsPage permissions={ALL} />, listed(rows));
    for (const chip of [t("col.filter.all"), t("col.filter.needs"), t("col.filter.paused")])
      expect(markup).toContain(chip);
    expect(markup).not.toContain(`>${t("agc.state.running")}<`);
    const client = cache();
    const denied = await showList(<AgentsPage permissions={[]} />, client);
    expect(denied).not.toContain("Agenten");
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  test("speaks English with the same structure", async () => {
    const markup = await showList(<AgentsPage permissions={ALL} />, listed(rows), "en");
    expect(markup).toContain("Agents");
    expect(markup).toContain("Needs you");
  });

  const planned = [
    {
      task: task({ id: "t-4", name: "Belege sammeln", grant_live: true }),
      run: run({ state: "running" }),
    },
    {
      task: task({
        id: "t-5",
        name: "Quartalsbericht",
        grant_live: true,
        schedule_run_at: "2026-12-12T08:00:00.000Z",
      }),
      run: null,
    },
    {
      task: task({ id: "t-6", name: "Nachfassen", grant_live: true }),
      run: run({ state: "sleeping" }),
    },
  ];

  test("planned agents get their own filter and badge, apart from the one that runs", async () => {
    const markup = await showList(<AgentsPage permissions={ALL} />, listed(planned));
    expect(count(markup, ">Geplant<")).toBeGreaterThanOrEqual(3);
    expect(markup).toContain(t("tasks.strip.scheduled"));
    expect(markup).toContain(t("tasks.strip.sleeping"));
    expect(markup).toContain("einmalig am 12.12.2026, 09:00");
    expect(markup).not.toContain("bei Ereignis");
    const english = await showList(<AgentsPage permissions={ALL} />, listed(planned), "en");
    expect(count(english, ">Planned<")).toBeGreaterThanOrEqual(3);
    expect(english).toContain("once on Dec 12, 2026");
  });

  test("without planned agents there is no planned filter", async () => {
    const markup = await showList(<AgentsPage permissions={ALL} />, listed(planned.slice(0, 1)));
    expect(markup).not.toContain(">Geplant<");
  });
});
