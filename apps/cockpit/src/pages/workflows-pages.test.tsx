import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { de as uiDe } from "@ui/i18n/de";
import { runOutcomeOf } from "@ui/lib/run-history";
import type { ReactElement } from "react";
import { renderInRouter } from "@/components/cockpit/patterns/test-utils";
import { WorkflowDetail, WorkflowDetailSkeleton, workflowServerCounts } from "@/features/workflows";
import { workflowCollectionKeys } from "@/features/workflows/api/workflow-collection";
import {
  runStatsByWorkflow,
  type WorkflowListItem,
  workflowChain,
  workflowState,
} from "@/features/workflows/model/workflow-collection";
import { NOW, workflow } from "@/features/workflows/model/workflow-collection-fixtures";
import {
  authorityKey,
  configuredEnvironmentOf,
  confirmedRun,
  latestResultValue,
  opensFullWorkflowPage,
  runEnvironmentOf,
  stepAverages,
} from "@/features/workflows/model/workflow-detail";
import { translate } from "@/lib/i18n";
import { WorkflowsPage } from "./workflows";

const t = (key: Parameters<typeof translate>[1], values?: Record<string, string | number>) =>
  translate("de", key, values);

describe("workflow collection model", () => {
  test("the state follows the operating status and the trigger", () => {
    expect(workflowState(workflow())).toBe("on");
    expect(workflowState(workflow({ operating_status: "failing" }))).toBe("needs");
    expect(workflowState(workflow({ operating_status: "waiting_approval" }))).toBe("needs");
    expect(workflowState(workflow({ operating_status: "disabled" }))).toBe("off");
    expect(
      workflowState(
        workflow({ effective_trigger: { kind: "request", source: "default", state: "active" } }),
      ),
    ).toBe("off");
  });

  test("the chain starts with the trigger and names the service of each step", () => {
    const chain = workflowChain(workflow(), "Bei Webhook", t);
    expect(chain.map((step) => [step.label, step.role])).toEqual([
      ["Bei Webhook", "trigger"],
      ["GitHub", "read"],
    ]);
  });

  test("14-day bars mark a failed day red over a successful run on the same day", () => {
    const today = new Date(NOW);
    const stats = runStatsByWorkflow(
      {
        groups: [
          {
            key: { workflow_id: "w", status: "completed" },
            buckets: [{ ts: NOW, executions: 2, duration_ms: duration(1000) }],
            totals: { executions: 2, duration_ms: duration(1000) },
          },
          {
            key: { workflow_id: "w", status: "failed" },
            buckets: [{ ts: NOW, executions: 1, duration_ms: duration(400) }],
            totals: { executions: 1, duration_ms: duration(400) },
          },
        ],
      },
      today,
    );
    const entry = stats.get("w");
    expect(entry?.bars.at(-1)).toBe("fail");
    expect(entry?.bars.filter((bar) => bar === "none")).toHaveLength(13);
    expect(entry?.runs).toBe(3);
    expect(entry?.averageMs).toBe(800);
  });

  test("step averages and the latest result come from the recent runs", () => {
    const averages = stepAverages([
      [{ step_key: "read", duration_ms: 400 }],
      [{ step_key: "read", duration_ms: 600 }],
    ]);
    expect(averages.get("read")).toContain("Ø");
    const rows = [{ name: "a" }];
    expect(
      latestResultValue({
        steps: [{ output_preview: rows, result_preview: null, status: "completed" }],
        markdown: "# x",
      }),
    ).toEqual(rows);
    expect(latestResultValue({ steps: [], markdown: "# x" })).toBe("# x");
  });
});

function duration(avg: number) {
  return { total: avg, avg, p50: avg, p95: avg, p99: avg, max: avg };
}

function cache(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
}

const show = (element: ReactElement, client: QueryClient, locale: "de" | "en" = "de") =>
  renderInRouter(<QueryClientProvider client={client}>{element}</QueryClientProvider>, locale);

function listed(items: WorkflowListItem[]): QueryClient {
  const client = cache();
  client.setQueryData(workflowCollectionKeys.list, {
    pages: [{ items, total: items.length, next: null, facets: null }],
    pageParams: [null],
  });
  client.setQueryData(workflowCollectionKeys.stats(null), { groups: [] });
  return client;
}

const many = [
  workflow(),
  workflow({ id: "w2", name: "Reconcile PayPal sales", operating_status: "failing" }),
  workflow({ id: "w3", name: "Weekly report", operating_status: "disabled", category: "finance" }),
];

describe("workflows page", () => {
  test("shows the count, + Neu, chips with counts, tiles with chains and bars", async () => {
    const markup = await show(<WorkflowsPage permissions={["workflow:read"]} />, listed(many));
    expect(markup).toContain("Workflows");
    expect(markup).toContain("+ Neu");
    expect(markup.split('data-slot="flow-chain"').length - 1).toBe(3);
    expect(markup.split('data-slot="run-bars"').length - 1).toBe(3);
    for (const chip of ["Alle", "Braucht dich", "Ein", "Aus"]) expect(markup).toContain(chip);
    expect(markup).toContain("Kategorie");
    expect(markup).toContain("Kacheln");
  });

  test("a failing workflow carries its reason on the state pill, without a separate strip", async () => {
    const markup = await show(<WorkflowsPage permissions={["workflow:read"]} />, listed(many));
    expect(markup).not.toContain('data-slot="needs-strip"');
    expect(markup).toContain(`title="${t("wfc.reason.failing")}"`);
  });

  test("while loading it shows placeholder tiles instead of an empty list or a zero count", async () => {
    const markup = await show(<WorkflowsPage permissions={["workflow:read"]} />, cache());
    expect(markup).toContain('data-slot="collection-skeleton"');
    expect(markup).toContain('data-view="tiles"');
    expect(markup).not.toContain('data-slot="empty-state"');
    expect(markup).not.toMatch(/<h1[^>]*>Workflows<span/);
  });

  test("shows a boundary without the read permission and speaks English", async () => {
    const client = cache();
    expect(await show(<WorkflowsPage permissions={[]} />, client)).not.toContain("+ Neu");
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    const english = await show(
      <WorkflowsPage permissions={["workflow:read"]} />,
      listed(many),
      "en",
    );
    expect(english).toContain("Needs you");
  });
});

describe("server facets", () => {
  test("facet counts from the first page become the chip counts and the total", () => {
    expect(workflowServerCounts({ total: 40, facets: { state: { all: 40, needs: 3 } } })).toEqual({
      total: 40,
      filters: { all: 40, needs: 3 },
    });
    expect(workflowServerCounts({ total: 2, facets: null })).toBeUndefined();
  });
});

describe("workflow detail", () => {
  test("shows the flow diagram, run history, latest result and the two actions", async () => {
    const client = cache();
    const item = workflow();
    client.setQueryData(["workflow", item.id, "detail-runs"], { items: [], total: 0 });
    client.setQueryData(["workflow", item.id, "versions", "chain"], {
      items: [{ id: "v1", version: 1, note: "created in chat" }],
    });
    client.setQueryData(workflowCollectionKeys.stats(item.id), { groups: [] });
    const markup = await show(<WorkflowDetail workflow={item} canWrite canRun />, client);
    expect(markup).toContain('data-slot="flow-diagram"');
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain(t("wfc.noResult"));
    expect(markup).toContain(t("wfc.run"));
    expect(markup).toContain(t("wfc.change"));
    expect(markup).toContain("v1");
  });

  test("pending runs, stats and versions show placeholders, never no result, 0 or an empty chain", async () => {
    const client = cache();
    const item = workflow();
    const markup = await show(<WorkflowDetail workflow={item} canWrite canRun />, client);
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain('data-testid="workflow-result-loading"');
    expect(markup).toContain('data-testid="workflow-versions-loading"');
    expect(markup).not.toContain(t("wfc.noResult"));
    expect(markup).not.toContain(uiDe.runs.empty);
    expect(markup).not.toMatch(/tabular-nums">0</);
  });

  test("the loading detail page keeps the header, flow, history, result and details aside", async () => {
    const markup = await show(<WorkflowDetailSkeleton />, cache());
    expect(markup).toContain('data-testid="workflow-detail-loading"');
    expect(markup).toContain('data-slot="detail-page-skeleton"');
    expect(markup).toContain("lg:grid-cols-[1fr_20rem]");
    expect(markup).toContain('data-slot="detail-aside-skeleton"');
    expect(markup).toContain('data-slot="flow-diagram-skeleton"');
    expect(markup).toContain('data-slot="run-history"');
    expect(markup).toContain(t("wfc.title"));
    expect(markup).not.toContain(t("wfc.noResult"));
  });
});

describe("workflow detail route", () => {
  test("the detail hosts status, history and use; build, approvals and queries open the full page", () => {
    for (const hash of ["", "#workflow-automation", "#workflow-section-use", "#workflow-run"])
      expect(opensFullWorkflowPage({ search: "", hash })).toBe(false);
    for (const hash of ["#workflow-section-build", "#workflow-section-approvals"])
      expect(opensFullWorkflowPage({ search: "", hash })).toBe(true);
    expect(opensFullWorkflowPage({ search: "?edit=1", hash: "" })).toBe(true);
    expect(opensFullWorkflowPage({ search: "?tab=schedule", hash: "" })).toBe(true);
  });

  test("the runs sheet and the review sheet open over the detail, not the full page", () => {
    for (const search of [
      "?runs=all",
      "?runs=all&runs_workflow=w1&runs_status=failed",
      "?review=skills",
    ])
      expect(opensFullWorkflowPage({ search, hash: "" })).toBe(false);
    expect(opensFullWorkflowPage({ search: "?runs=all&edit=1", hash: "" })).toBe(true);
  });
});

const UNTIL_REVOKED = {
  state: "approved" as const,
  ready_for_new_run: true,
  authority_id: null,
  valid_from: null,
  workflow_version_id: "v1",
  version: 1,
  valid_until: null,
  max_runs: null,
  remaining_runs: null,
};

function run(id: string, held_effects: boolean) {
  return {
    id,
    status: "succeeded",
    held_effects,
    created_at: NOW,
    started_at: NOW,
    finished_at: "2026-12-05T08:00:01.000Z",
  };
}

describe("a confirmed workflow on its detail page", () => {
  test("details name production and the approval until revoked, not test and no approval", async () => {
    const client = cache();
    const item = workflow({
      current_version_id: "v1",
      authority_environments: { dev: null, prod: UNTIL_REVOKED },
    });
    client.setQueryData(["workflow", item.id, "detail-runs"], { items: [], total: 0 });
    client.setQueryData(["workflow", item.id, "versions", "chain"], { items: [] });
    client.setQueryData(workflowCollectionKeys.stats(item.id), { groups: [] });
    const markup = await show(<WorkflowDetail workflow={item} canWrite canRun />, client);
    expect(markup).toContain(t("wfc.env.prod"));
    expect(markup).toContain(t("wfc.authority.untilRevoked"));
    expect(markup).toContain(`${t("wfc.authority.untilRevoked")} · ${t("wfc.version", { n: 1 })}`);
    expect(markup).toMatch(
      new RegExp(`${t("wfc.environment")}</[^>]+>(<[^>]+>)*${t("wfc.env.prod")}<`),
    );
  });

  test("a run whose writes were held is listed as held and stays out of the success rate", async () => {
    const client = cache();
    const item = workflow({ current_version_id: "v1" });
    client.setQueryData(["workflow", item.id, "detail-runs"], {
      items: [run("held", true), run("sent", false)],
      total: 2,
    });
    client.setQueryData(["workflow", item.id, "versions", "chain"], { items: [] });
    client.setQueryData(workflowCollectionKeys.stats(item.id), { groups: [] });
    const markup = await show(<WorkflowDetail workflow={item} canWrite canRun />, client);
    expect(markup).toContain(t("runs.list.held"));
    expect(markup).toContain(uiDe.runs.outcome.held);
    expect(markup).toContain("100 %");
    const onlyHeld = cache();
    onlyHeld.setQueryData(["workflow", item.id, "detail-runs"], {
      items: [run("held", true)],
      total: 1,
    });
    onlyHeld.setQueryData(["workflow", item.id, "versions", "chain"], { items: [] });
    onlyHeld.setQueryData(workflowCollectionKeys.stats(item.id), { groups: [] });
    const heldOnly = await show(<WorkflowDetail workflow={item} canWrite canRun />, onlyHeld);
    expect(heldOnly).not.toContain("100 %");
    expect(heldOnly).not.toContain(`>${uiDe.runs.outcome.success}<`);
  });

  test("the confirmed version runs in its environment; another version or a revoked one does not", () => {
    const confirmed = { dev: null, prod: UNTIL_REVOKED };
    expect(confirmedRun(confirmed, "v1")).toEqual({
      environment: "prod",
      versionId: "v1",
      version: 1,
    });
    expect(runEnvironmentOf(confirmed, "v1")).toBe("prod");
    expect(runEnvironmentOf(confirmed, "v2")).toBeNull();
    expect(configuredEnvironmentOf(confirmed, "v2", "dev")).toBe("dev");
    const revoked = {
      dev: null,
      prod: { ...UNTIL_REVOKED, state: "revoked" as const, ready_for_new_run: false },
    };
    expect(confirmedRun(revoked, "v1")).toBeNull();
    expect(authorityKey(revoked.prod)).toBe("wfc.authority.lapsed");
    expect(authorityKey(UNTIL_REVOKED)).toBe("wfc.authority.untilRevoked");
    expect(authorityKey({ ...UNTIL_REVOKED, max_runs: 3 })).toBe("wfc.authority.approved");
    expect(authorityKey(null)).toBe("wfc.authority.none");
  });

  test("held runs read as held in the run list and in the 14-day bars", () => {
    expect(runOutcomeOf({ status: "succeeded", held_effects: true })).toBe("held");
    expect(runOutcomeOf({ status: "succeeded", held_effects: false })).toBe("success");
    const stats = runStatsByWorkflow(
      {
        groups: [
          {
            key: { workflow_id: "w", outcome: "succeeded" },
            buckets: [{ ts: NOW, executions: 1, duration_ms: duration(1000) }],
            totals: { executions: 1, duration_ms: duration(1000) },
          },
          {
            key: { workflow_id: "w", outcome: "held" },
            buckets: [{ ts: NOW, executions: 1, duration_ms: duration(1000) }],
            totals: { executions: 1, duration_ms: duration(1000) },
          },
        ],
      },
      new Date(NOW),
    );
    expect(stats.get("w")?.bars.at(-1)).toBe("held");
  });
});
