import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { type RunOutcome, runHistoryRate } from "../../../../../packages/ui/src/lib/run-history.ts";
import { workflows } from "../../db/schema/index.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { jsonResponse } from "../../test-helpers/mock-http.ts";
import {
  app,
  browserHeaders,
  ctx,
  fixture,
  remote,
  setupWorkflowAuthorities,
} from "./workflow-authorities-fixtures.ts";

setupWorkflowAuthorities();

type Run = { id: string; status: string; held_effects?: boolean };
type Translate = (key: string) => string;
type WeekCountKind = "total" | "failed" | "finished" | "held" | "trial";
interface CockpitViews {
  runStatsByWorkflow(stats: unknown, now: Date): Map<string, { bars: RunOutcome[] }>;
  finishedRuns(runs: readonly Run[]): Run[];
  compactHistoryRun(run: Run, t: Translate): { id: string; outcome: RunOutcome; note?: string };
  panelHistoryRun(run: Run, t: Translate): { id: string; tone: string; label: string };
  weekCountQuery(kind: WeekCountKind): Record<string, string>;
  weekSuccessRate(counts: {
    finished: number;
    failed: number;
    held: number;
    trial: number;
  }): number | null;
  t: Translate;
  statusLabel(t: Translate, status: string): string;
}

async function cockpitViews(): Promise<CockpitViews> {
  const load = (path: string) => import(`../../../../cockpit/src/${path}`);
  const [collection, views, i18n, status] = await Promise.all([
    load("features/workflows/model/workflow-collection.ts"),
    load("features/workflows/model/workflow-run-views.ts"),
    load("lib/i18n.ts"),
    load("lib/status-label.ts"),
  ]);
  return {
    runStatsByWorkflow: collection.runStatsByWorkflow,
    finishedRuns: views.finishedRuns,
    compactHistoryRun: views.compactHistoryRun,
    panelHistoryRun: views.panelHistoryRun,
    weekCountQuery: views.weekCountQuery,
    weekSuccessRate: views.weekSuccessRate,
    t: (key) => i18n.translate("de", key),
    statusLabel: status.statusLabel,
  };
}

async function json<T>(path: string): Promise<T> {
  const response = await app.request(path, { headers: browserHeaders });
  expect(response.status, path).toBe(200);
  return (await response.json()) as T;
}

async function confirmed() {
  const f = await fixture(remote.baseUrl);
  await ctx.db
    .update(workflows)
    .set({ draft_version_id: f.version.id })
    .where(eq(workflows.id, f.workflow.id));
  const review = await app.request(`${f.previewPath}?environment=prod`, {
    headers: browserHeaders,
  });
  const { digest } = (await review.json()) as { digest: string };
  const granted = await app.request(`${f.base}/execution-authorities`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      execution_environment: "prod",
      expected_manifest_digest: digest,
      valid_from: f.body.valid_from,
      valid_until: null,
      max_runs: null,
      activation: { expected_current_version_id: null },
    }),
  });
  expect(granted.status).toBe(201);
  return f;
}

async function runNow(f: Awaited<ReturnType<typeof fixture>>, key: string): Promise<string> {
  const response = await app.request("/v1/executions", {
    method: "POST",
    headers: { ...browserHeaders, "x-subkit-environment": "prod" },
    body: JSON.stringify({
      source: "saved",
      workflow_id: f.workflow.id,
      version_id: f.version.id,
      hold_writes: false,
      idempotency_key: key,
    }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { execution_id: string }).execution_id;
}

async function heldRerun(id: string): Promise<void> {
  const response = await app.request(`/v1/executions/${id}/rerun`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({}),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ hold_writes: true });
}

test("the compact and the full workflow page label held runs alike and rate the same runs the same", async () => {
  const {
    runStatsByWorkflow,
    finishedRuns,
    compactHistoryRun,
    panelHistoryRun,
    weekCountQuery,
    weekSuccessRate,
    t,
    statusLabel,
  } = await cockpitViews();
  const f = await confirmed();
  remote.setHandler((_, res) => jsonResponse(res, 200, { ok: true }));
  const sent = await runNow(f, "views-sent");
  await heldRerun(sent);
  await heldRerun(sent);
  remote.setHandler((_, res) => jsonResponse(res, 500, { error: "down" }));
  await runNow(f, "views-failed");
  remote.setHandler((_, res) => jsonResponse(res, 200, { ok: true }));

  const compactItems = (
    await json<{ items: Run[] }>(`/v1/executions?workflow_id=${f.workflow.id}&limit=10`)
  ).items;
  const fullItems = (
    await json<{ items: Run[] }>(`/v1/executions?workflow_id=${f.workflow.id}&limit=12`)
  ).items;
  expect(compactItems.filter((run) => run.held_effects)).toHaveLength(2);

  const now = await databaseNow(ctx.db);
  const windowFrom = new Date(now.getTime() - 13 * 24 * 60 * 60_000);
  windowFrom.setHours(0, 0, 0, 0);
  const stats = await json<unknown>(
    `/v1/stats/executions?${new URLSearchParams({
      bucket: "day",
      from: windowFrom.toISOString(),
      group_by: "workflow_id,outcome",
      fill: "none",
      workflow_id: f.workflow.id,
    })}`,
  );
  const bars = runStatsByWorkflow(stats, now).get(f.workflow.id)?.bars ?? [];
  const compact = finishedRuns(compactItems).map((run) => compactHistoryRun(run, t));
  const compactRate = runHistoryRate(
    bars,
    compact.map((run) => run.outcome),
  );

  const from = new Date(now.getTime() - 7 * 24 * 60 * 60_000).toISOString();
  const count = async (kind: WeekCountKind) =>
    (
      await json<{ total: number }>(
        `/v1/executions?${new URLSearchParams({
          workflow_id: f.workflow.id,
          started_from: from,
          ...weekCountQuery(kind),
          limit: "1",
        })}`,
      )
    ).total;
  const week = {
    finished: await count("finished"),
    failed: await count("failed"),
    held: await count("held"),
    trial: await count("trial"),
  };
  expect(week).toEqual({ finished: 4, failed: 1, held: 2, trial: 0 });
  const fullRate = weekSuccessRate(week);
  const panel = fullItems.map((run) => panelHistoryRun(run, t));

  expect(compactRate).toBe(50);
  expect(fullRate).toBe(compactRate);
  const held = t("runs.list.held");
  for (const run of compact) {
    const row = panel.find((entry) => entry.id === run.id);
    expect(row).toBeDefined();
    expect(run.outcome === "held").toBe(row?.label === held);
    if (run.outcome === "held") {
      expect(run.note).toBe(held);
      expect(row?.tone).toBe("warning");
      expect(row?.label).not.toBe(statusLabel(t, "succeeded"));
    }
  }
}, 120_000);
