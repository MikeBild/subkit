import { describe, expect, setSystemTime, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { Bootstrap } from "@/api/client";
import { SessionContext } from "@/app/session-context";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import {
  CONVERSATION_ID,
  latestRun,
  run,
  TASK_ID,
  task,
  usagePeriod,
} from "@/features/tasks/model/tasks-fixtures";
import {
  emptyDraft,
  scheduleDraft,
  type TaskRun,
  type TaskUsage,
  type TaskView,
} from "@/features/tasks/model/tasks-model";
import { TaskDetail, TaskPage } from "@/features/tasks/ui/tasks-detail";
import { TaskFormFields, TaskScheduleFields } from "@/features/tasks/ui/tasks-form";
import { TaskRunsTab } from "@/features/tasks/ui/tasks-runs";
import { translate } from "@/lib/i18n";
import { AgentDetailPage } from "@/pages/agent-detail";
import { AgentsPage } from "@/pages/agents";

const ALL = [
  "task:read",
  "task:write",
  "task:run",
  "task:delete",
  "task:pause",
  "task:resume",
  "task:grant",
  "task_run:read",
  "task_run:abort",
  "conversation:read",
  "conversation:write",
  "audit:read",
  "workflow:read",
  "connector:read",
];

const without = (...gone: string[]) => ALL.filter((permission) => !gone.includes(permission));

function cache(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
}

function show(element: ReactElement, client: QueryClient, locale: "de" | "en" = "de") {
  return renderInRouter(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
    locale,
  );
}

const SESSION = { principal: { id: "viewer" }, permissions: ALL } as unknown as Bootstrap;
const showList = (element: ReactElement, client: QueryClient, locale: "de" | "en" = "de") =>
  show(
    <SessionContext.Provider value={SESSION}>{element}</SessionContext.Provider>,
    client,
    locale,
  );

const count = (markup: string, needle: string) => markup.split(needle).length - 1;
const has = (markup: string, testId: string) => markup.includes(`data-testid="${testId}"`);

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

describe("agent detail", () => {
  test("shows trigger, goal, uses and inbox, asks to allow starting alone and offers the chat for a failed run", async () => {
    const client = cache();
    const item = task({ grant_live: false });
    client.setQueryData(["task", item.id], item);
    client.setQueryData(["task-runs", item.id, "list"], {
      items: [run({ state: "failed" }), run({ id: "r-2", state: "completed" })],
      total: 2,
    });
    const markup = await showList(<AgentDetailPage id={item.id} permissions={ALL} />, client);
    expect(markup).toContain('data-slot="flow-diagram"');
    expect(markup).toContain(item.goal);
    expect(count(markup, item.goal)).toBe(1);
    expect(markup).toContain(t("agc.allowAsk"));
    expect(markup).toContain(t("agc.allow"));
    expect(count(markup, t("agc.discuss"))).toBeGreaterThanOrEqual(2);
    expect(markup).toContain('data-slot="run-history"');
  });

  test("a failed run names its reason in words, never the raw code", async () => {
    const client = cache();
    const item = task({ grant_live: true });
    client.setQueryData(["task", item.id], item);
    client.setQueryData(["task-runs", item.id, "list"], {
      items: [run({ state: "failed", failure_code: "deadline_exceeded" })],
      total: 1,
    });
    const markup = await showList(<AgentDetailPage id={item.id} permissions={ALL} />, client);
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).not.toContain("deadline_exceeded");
  });

  test("an allowed agent shows that it starts on its own", async () => {
    const client = cache();
    const item = task({ grant_live: true });
    client.setQueryData(["task", item.id], item);
    client.setQueryData(["task-runs", item.id, "list"], { items: [], total: 0 });
    const markup = await showList(<AgentDetailPage id={item.id} permissions={ALL} />, client);
    expect(markup).toContain(t("agc.allowed"));
    expect(markup).not.toContain(t("agc.allowAsk"));
  });

  test("a pending agent shows the detail layout as a skeleton, not a blank page", async () => {
    const markup = await showList(<AgentDetailPage id={TASK_ID} permissions={ALL} />, cache());
    expect(markup).toContain('data-testid="agent-detail-loading"');
    expect(markup).toContain('data-slot="detail-page-skeleton"');
    expect(markup).toContain('data-slot="flow-diagram-skeleton"');
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain(t("agc.title"));
    expect(markup).not.toContain("Noch keine Runs.");
  });

  test("pending runs keep the run history figures as placeholders, never 0 or no runs", async () => {
    const client = cache();
    const item = task({ grant_live: true });
    client.setQueryData(["task", item.id], item);
    const markup = await showList(<AgentDetailPage id={item.id} permissions={ALL} />, client);
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).not.toContain("Noch keine Runs.");
    expect(markup).not.toMatch(/tabular-nums">0</);
  });
});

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
    expect(markup).toContain("wartet auf deine Erlaubnis");
    expect(markup).toContain("letzter Run fehlgeschlagen");
    expect(markup).toContain("Pausiert");
    expect(markup).toContain("+ Neu");
  });

  test("filter chips show states with agents, hide empty ones and never load without permission", async () => {
    const markup = await showList(<AgentsPage permissions={ALL} />, listed(rows));
    for (const chip of ["Alle", "Braucht dich", "Pausiert"]) expect(markup).toContain(chip);
    expect(markup).not.toContain(">Läuft<");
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
});

describe("task detail", () => {
  function detail(
    taskChange: Partial<TaskView>,
    latest: TaskRun | null,
    options: {
      permissions?: string[];
      question?: string | null;
      usage?: TaskUsage;
      locale?: "de" | "en";
    } = {},
  ) {
    const client = cache();
    const current = task({ latest_run: latestRun(latest), ...taskChange });
    client.setQueryData(["task-runs", TASK_ID, "list"], {
      items: latest ? [latest] : [],
      total: latest ? 1 : 0,
    });
    if (latest && options.question !== undefined)
      client.setQueryData(["task-run", latest.id], {
        ...latest,
        pending_question: options.question,
      });
    if (options.usage) client.setQueryData(["task-usage", TASK_ID], options.usage);
    return show(
      <TaskDetail task={current} permissions={options.permissions ?? ALL} />,
      client,
      options.locale,
    );
  }
  const strip = (markup: string) =>
    ["answer", "review", "allow", "resume"].filter((action) => has(markup, `task-strip-${action}`));

  test("the status strip carries exactly the one action of each state", async () => {
    const waiting = await detail({}, run({ state: "waiting", waiting_reason: "question" }));
    expect(strip(waiting)).toEqual(["answer"]);
    expect(waiting).toContain(`/chat/${CONVERSATION_ID}"`);
    expect(waiting).toContain("Der Run wartet auf deine Antwort.");
    const ready = await detail({}, run({ state: "result_ready" }));
    expect(strip(ready)).toEqual([]);
    expect(ready).toContain('data-testid="task-review-section"');
    expect(ready).toContain('data-testid="task-review-section-accept"');
    expect(strip(await detail({}, run({ state: "failed", failure_code: "turn_failed" })))).toEqual(
      [],
    );
    expect(
      strip(
        await detail({ paused_at: "2026-11-01T00:00:00Z", paused_reason: "owner_request" }, null),
      ),
    ).toEqual(["resume"]);
    expect(strip(await detail({ schedule_cron: "0 7 * * *", grant_live: false }, null))).toEqual([
      "allow",
    ]);
    expect(strip(await detail({ schedule_cron: "0 7 * * *", grant_live: true }, null))).toEqual([]);
    for (const state of ["running", "sleeping", "completed", "aborted"] as const)
      expect(strip(await detail({}, run({ state })))).toEqual([]);
    expect(strip(await detail({}, null))).toEqual([]);
  });

  test("a failed run shows the error card with its reason, a retry and the chat, never to continue", async () => {
    const ended = run({ state: "failed", failure_code: "turn_limit_reached" });
    const markup = await detail({}, ended);
    expect(strip(markup)).toEqual([]);
    expect(count(markup, 'data-slot="status-strip-action"')).toBe(0);
    expect(has(markup, "task-failed")).toBe(true);
    expect(markup).toContain("Aufgabe fehlgeschlagen");
    expect(markup).toContain("Der Run hat sein Rundenlimit erreicht und wurde beendet.");
    expect(has(markup, "task-failed-retry")).toBe(true);
    expect(count(markup, ">Erneut versuchen<")).toBe(1);
    expect(has(markup, "task-failed-chat")).toBe(true);
    expect(markup).not.toContain(">Fortsetzen<");
    const english = await detail({}, ended, { locale: "en" });
    expect(english).toContain("The run reached its round limit and has ended.");
    expect(
      has(
        await detail({}, ended, { permissions: without("conversation:read") }),
        "task-failed-chat",
      ),
    ).toBe(false);
    expect(
      has(await detail({}, ended, { permissions: without("task:run") }), "task-failed-retry"),
    ).toBe(false);
    const unknown = await detail({}, run({ state: "failed", failure_code: null }));
    expect(unknown).toContain("Der Run kam nicht zu Ende.");
  });

  test("every action exists once: start in the header, the rest in the menu or the strip", async () => {
    const markup = await detail({}, run({ state: "waiting", waiting_reason: "question" }));
    expect(count(markup, "<h1")).toBe(1);
    expect(count(markup, 'data-testid="task-start"')).toBe(1);
    expect(count(markup, 'data-testid="task-menu"')).toBe(1);
    expect(count(markup, 'data-slot="status-strip-action"')).toBe(1);
    expect(count(markup, ">Antworten<")).toBe(1);
    expect(count(markup, ">Starten<")).toBe(1);
    expect(has(markup, "detail-back")).toBe(true);
  });

  test("start is unavailable, with a reason, while a run is open or the task is paused", async () => {
    expect(has(await detail({}, run({ state: "running" })), "task-start-blocked")).toBe(true);
    expect(
      has(await detail({ paused_at: "2026-11-01T00:00:00Z" }, null), "task-start-blocked"),
    ).toBe(true);
    expect(has(await detail({}, run({ state: "completed" })), "task-start-blocked")).toBe(false);
    expect(
      has(await detail({}, null, { permissions: without("task:run") }), "task-start-blocked"),
    ).toBe(true);
  });

  test("tabs follow the agreed order and hide what the person may not read", async () => {
    const markup = await detail({}, null);
    const order = ["overview", "runs", "schedule", "permissions", "history"].map((tab) =>
      markup.indexOf(`data-testid="detail-tasks-tabs-tab-${tab}"`),
    );
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const label of ["Überblick", "Runs", "Zeitplan", "Darf", "Verlauf"])
      expect(markup).toContain(label);
    const reader = await detail({}, null, { permissions: ["task:read"] });
    expect(has(reader, "detail-tasks-tabs-tab-runs")).toBe(false);
    expect(has(reader, "detail-tasks-tabs-tab-history")).toBe(false);
    expect(has(reader, "task-menu")).toBe(false);
  });

  test("the overview is plain: goal, tiles, done-when and steps, technical data collapsed", async () => {
    const markup = await detail(
      {},
      run({
        state: "sleeping",
        next_check_at: "2026-11-19T13:30:00Z",
        sleep_reason: "Zahlungseingang",
      }),
    );
    expect(markup).toContain("Follows up on open invoices until they are paid.");
    for (const tile of ["waiting", "next", "usage"])
      expect(has(markup, `task-tile-${tile}`)).toBe(true);
    expect(has(markup, "task-tile-now")).toBe(false);
    for (const words of [
      "Wartet auf",
      "Zahlungseingang",
      "Nächste Prüfung",
      "2026-11-19T13:30:00Z",
      "Fertig, wenn",
      "Schritte",
      "Ergebnis bestätigen",
    ])
      expect(markup).toContain(words);
    expect(has(markup, "detail-tasks-technical-toggle")).toBe(true);
    expect(markup).not.toContain("a".repeat(64));
    expect(markup).not.toContain(TASK_ID);
    expect(markup).not.toMatch(/>prod</);
  });

  test("a waiting run quotes its open question in the viewer's quotation marks", async () => {
    const waiting = run({ state: "waiting", waiting_reason: "question" });
    const asked = await detail({}, waiting, { question: "Darf ich Lena die Erinnerung schicken?" });
    expect(asked).toContain("Wartet auf dich: „Darf ich Lena die Erinnerung schicken?“");
    expect(asked).not.toContain("Der Run wartet auf deine Antwort.");
    expect(strip(asked)).toEqual(["answer"]);
    expect(
      await detail({}, waiting, { question: "May I send Lena the reminder?", locale: "en" }),
    ).toContain("Waiting for you: “May I send Lena the reminder?”");
    expect(await detail({}, waiting, { question: null })).toContain(
      "Der Run wartet auf deine Antwort.",
    );
  });

  test("a start that is due but held reads as one phrase, never as a past date", async () => {
    const held = await detail(
      { schedule_cron: "0 7 * * *", next_start_at: "2020-01-01T07:00:00Z", grant_live: false },
      null,
    );
    expect(held).toContain("fällig, wartet auf Erlaubnis");
    expect(held).not.toContain("2020-01-01T07:00:00Z");
    expect(strip(held)).toEqual(["allow"]);
    const planned = await detail(
      { schedule_cron: "0 7 * * *", next_start_at: "2999-01-01T07:00:00Z", grant_live: true },
      null,
    );
    expect(planned).toContain("2999-01-01T07:00:00Z");
    expect(planned).not.toContain("fällig");
  });

  test("the usage tile shows the last run and the month, with gaps said plainly", async () => {
    const month = usagePeriod({ period: "current_month", task_run_id: null });
    const priced = await detail({}, null, {
      usage: {
        last_run: usagePeriod(),
        current_month: {
          ...month,
          cost: { amount: 3.5, currency: "USD", unpriced_models: ["local-model"] },
        },
        last_run_notice: null,
      },
    });
    expect(priced).toContain("Verbrauch");
    expect(priced).toContain("Letzter Run: 0,42");
    expect(priced).toContain("Dieser Monat: mind. 3,50");
    expect(has(priced, "task-usage-help")).toBe(true);
    const gaps = await detail({}, null, {
      usage: {
        last_run: usagePeriod({ attribution: "conversation_removed", calls: 0, cost: null }),
        current_month: { ...month, cost: null },
        last_run_notice: null,
      },
    });
    const costly = await detail({}, null, {
      usage: {
        last_run: usagePeriod({ cost: { amount: 6.2, currency: "USD", unpriced_models: [] } }),
        current_month: month,
        last_run_notice: { run_cost_usd: 6.2, threshold_usd: 5 },
      },
    });
    expect(has(costly, "task-usage-run-notice")).toBe(true);
    expect(costly).toContain("mehr als 5,00");
    expect(gaps).toContain("Letzter Run: nicht mehr zuordenbar");
    expect(gaps).toContain("Dieser Monat: 12.500 Token");
    const idle = await detail({}, null, {
      usage: {
        last_run: usagePeriod({ task_run_id: null, calls: 0, tokens: 0, cost: null }),
        current_month: { ...month, calls: 0, tokens: 0, cost: null },
        last_run_notice: null,
      },
      locale: "en",
    });
    expect(idle).toContain("Last run: nothing yet");
    expect(idle).toContain("This month: nothing yet");
  });

  test("actions a person may not take are not offered", async () => {
    expect(
      strip(await detail({}, run({ state: "result_ready" }), { permissions: without("task:run") })),
    ).toEqual([]);
    expect(
      strip(
        await detail({ schedule_cron: "0 7 * * *" }, null, {
          permissions: without("task:grant"),
        }),
      ),
    ).toEqual([]);
    expect(
      strip(
        await detail({}, run({ state: "waiting" }), { permissions: without("conversation:read") }),
      ),
    ).toEqual([]);
    expect(
      strip(
        await detail({ paused_at: "2026-11-01T00:00:00Z" }, null, {
          permissions: without("task:resume"),
        }),
      ),
    ).toEqual([]);
  });

  test("speaks English with the same structure", async () => {
    const markup = await detail({}, run({ state: "result_ready" }), { locale: "en" });
    for (const words of [
      "Review result",
      "Start",
      "Overview",
      "Runs",
      "Schedule",
      "Permissions",
      "History",
      "Done when",
    ])
      expect(markup).toContain(words);
  });

  test("the page shows a boundary without the read permission and a skeleton while loading", async () => {
    const client = cache();
    const denied = await show(<TaskPage permissions={[]} />, client);
    expect(has(denied, "resource-permission-alert")).toBe(true);
    const loading = await show(<TaskPage permissions={ALL} />, cache());
    expect(has(loading, "detail-tasks-loading")).toBe(true);
  });
});

describe("task runs tab", () => {
  const tab = (runs: TaskRun[], state: { pending?: boolean; failed?: boolean } = {}) =>
    show(
      <TaskRunsTab
        runs={runs}
        total={runs.length}
        pending={Boolean(state.pending)}
        failed={Boolean(state.failed)}
        onRetry={() => {}}
        onOpen={() => {}}
      />,
      cache(),
    );

  test("lists runs in one table whose rows open the run", async () => {
    const markup = await tab([
      run({ state: "completed", ended_at: "2026-11-19T09:45:00.000Z", trigger: "cron" }),
      run({ id: "r-2", state: "failed", failure_code: "deadline_exceeded" }),
    ]);
    expect(markup).toContain("2 Runs");
    for (const words of ["fertig", "fehlgeschlagen", "nach Zeitplan", "von Hand"])
      expect(markup).toContain(words);
    expect(has(markup, "task-runs-row-0")).toBe(true);
    expect(markup).toContain("Run vom 2026-11-19T09:00:00.000Z öffnen");
  });

  test("has an empty, a loading and an error state", async () => {
    expect(await tab([])).toContain("Noch kein Run.");
    expect(has(await tab([], { pending: true }), "task-runs-skeleton-row-0")).toBe(true);
    const failed = await tab([], { failed: true });
    expect(failed).toContain("Die Runs konnten nicht geladen werden.");
    expect(failed).toContain(translate("de", "session.retry"));
  });
});

describe("task form", () => {
  const fields = (choosesEnvironment = false) =>
    show(
      <TaskFormFields
        draft={emptyDraft("Europe/Berlin")}
        onChange={() => {}}
        workflowOptions={[{ value: "w1", label: "Zahlungsabgleich" }]}
        connectorOptions={[{ value: "c1", label: "Buchhaltung" }]}
        choosesEnvironment={choosesEnvironment}
      />,
      cache(),
    );

  test("asks three things first and keeps everything else collapsed", async () => {
    const markup = await fields();
    const order = ["task-form-goal", "task-form-done-when", "task-form-use", "task-form-more"].map(
      (id) => markup.indexOf(`data-testid="${id}"`),
    );
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const words of [
      "Was soll erledigt werden?",
      "Woran erkennst du, dass es fertig ist?",
      "Womit darf gearbeitet werden?",
      "Zahlungsabgleich",
      "Buchhaltung",
      "Weitere Einstellungen",
    ])
      expect(markup).toContain(words);
    for (const hidden of ["task-form-name", "task-schedule-option", "task-form-deadline"])
      expect(has(markup, hidden)).toBe(false);
    expect(markup).not.toContain('<textarea id="task-form-plan"');
  });

  test("the schedule is a choice, and the cron expression only shows under the own rhythm", async () => {
    const schedule = (change: Parameters<typeof scheduleDraft>[0], option?: string) =>
      show(
        <TaskScheduleFields
          value={{
            ...scheduleDraft(change, "Europe/Berlin"),
            ...(option ? { option: option as "once" } : {}),
          }}
          onChange={() => {}}
        />,
        cache(),
      );
    const manual = await schedule(null);
    for (const option of ["manual", "once", "daily", "weekdays", "weekly", "custom"])
      expect(has(manual, `task-schedule-option-${option}`)).toBe(true);
    for (const label of [
      "Nur von Hand",
      "Einmal am …",
      "Täglich",
      "Werktags",
      "Wöchentlich",
      "Eigener Rhythmus",
    ])
      expect(manual).toContain(label);
    expect(manual).toContain("Die Aufgabe startet nur, wenn du sie startest.");
    expect(has(manual, "task-schedule-cron")).toBe(false);
    expect(has(manual, "task-schedule-zone")).toBe(false);

    const daily = await schedule({
      schedule_cron: "0 7 * * *",
      schedule_timezone: "Europe/Berlin",
      schedule_run_at: null,
    });
    expect(has(daily, "task-schedule-time")).toBe(true);
    expect(has(daily, "task-schedule-zone")).toBe(true);
    expect(has(daily, "task-schedule-cron")).toBe(false);
    expect(daily).toContain("Nächster Start: ");

    const weekly = await schedule({
      schedule_cron: "0 7 * * 2",
      schedule_timezone: "Europe/Berlin",
      schedule_run_at: null,
    });
    expect(has(weekly, "task-schedule-weekday")).toBe(true);

    const once = await schedule(null, "once");
    expect(has(once, "task-schedule-run-at")).toBe(true);
    expect(has(once, "task-schedule-time")).toBe(false);

    const custom = await schedule({
      schedule_cron: "*/30 * * * *",
      schedule_timezone: "Europe/Berlin",
      schedule_run_at: null,
    });
    expect(has(custom, "task-schedule-cron")).toBe(true);
    expect(custom).toContain("Startet alle 30 Minuten.");
  });
});
