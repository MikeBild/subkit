import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import type { components } from "@cli-core/engine-api/openapi";
import {
  connectorCard,
  connectorCollectionConfig,
  connectorHealth,
  connectorKind,
  connectorUsageBars,
  signInMethod,
  signinFinished,
  signinStrip,
  sortCards,
  testOutcome,
  usageBySlug,
  usageWindowStart,
} from "./connectors-model";

type Connector = components["schemas"]["Connector"];
const base = {
  id: "c1",
  display_name: "Gmail",
  slug: "gmail",
  environment: "prod",
  health_state: "ok",
  needs_reauth: false,
  auth_type: "oauth2",
  last_tested_at: null,
  updated_at: "u",
  enabled: true,
  category: "communication",
} as unknown as Connector;

describe("sign-in finished signal", () => {
  it("reads the stream payload of a finished sign-in", () => {
    expect(
      signinFinished(
        "connector.oauth.signin_finished",
        JSON.stringify({
          connector_id: "c1",
          attention_id: "connector:c1",
          outcome: "failed",
          reason: "token_exchange_failed",
        }),
      ),
    ).toEqual({ connectorId: "c1", outcome: "failed", reason: "token_exchange_failed" });
    expect(
      signinFinished(
        "connector.oauth.signin_finished",
        JSON.stringify({ connector_id: "c1", outcome: "succeeded" }),
      )?.reason,
    ).toBeNull();
  });
  it("ignores other events and malformed data", () => {
    expect(signinFinished("connector.updated", "{}")).toBeNull();
    expect(signinFinished("connector.oauth.signin_finished", "nope")).toBeNull();
    expect(
      signinFinished("connector.oauth.signin_finished", JSON.stringify({ outcome: "succeeded" })),
    ).toBeNull();
    expect(
      signinFinished(
        "connector.oauth.signin_finished",
        JSON.stringify({ connector_id: "c", outcome: "maybe" }),
      ),
    ).toBeNull();
  });
  it("one strip per outcome", () => {
    expect(signinStrip({ connectorId: "c", outcome: "succeeded", reason: null }).tone).toBe(
      "success",
    );
    expect(signinStrip({ connectorId: "c", outcome: "failed", reason: "x" }).key).toBe(
      "cn.signin.failed",
    );
  });
});

describe("connectors", () => {
  afterEach(() => {
    setSystemTime();
  });
  it("health: needs_reauth wins, then retirement, ok is healthy, degraded stays", () => {
    expect(connectorHealth({ health_state: "ok", needs_reauth: true })).toBe("reauth");
    expect(connectorHealth({ health_state: "needs_reauth", needs_reauth: false })).toBe("reauth");
    expect(connectorHealth({ health_state: "ok", needs_reauth: false })).toBe("healthy");
    expect(connectorHealth({ health_state: "needs_update", needs_reauth: false })).toBe("gone");
    expect(connectorHealth({ health_state: "degraded", needs_reauth: false })).toBe("degraded");
  });
  it("an announced retirement far away is shown but does not need anyone", () => {
    const at = (sunset_at: string) =>
      connectorCard(
        {
          ...base,
          health_state: "needs_update",
          health_error_code: "endpoint_deprecated",
          sunset_at,
        },
        0,
      );
    setSystemTime(new Date("2026-12-19T12:00:00Z"));
    expect(at("2028-03-10T00:00:00Z")).toMatchObject({ health: "retiring", attention: false });
    expect(at("2026-12-29T12:00:00Z")).toMatchObject({ health: "retiring", attention: true });
    expect(at("2026-12-18T12:00:00Z")).toMatchObject({ health: "gone", attention: true });
  });
  it("sign-in method follows the auth type", () => {
    expect(signInMethod("oauth2")).toBe("account");
    expect(signInMethod("bearer")).toBe("key");
    expect(signInMethod("aws_sigv4")).toBe("secured");
  });
  it("card maps dev to the test environment and falls back to updated_at for the last sync", () => {
    const c = connectorCard({ ...base, environment: "dev" }, 2);
    expect(c).toMatchObject({
      env: "test",
      lastSync: "u",
      usedBy: 2,
      method: "account",
      health: "healthy",
    });
  });
  it("names the driver and counts tools only for an MCP server that reported them", () => {
    expect(connectorCard({ ...base, driver: "http", tools_count: 4 }, 0)).toMatchObject({
      driver: "http",
      tools: null,
    });
    expect(connectorCard({ ...base, driver: "mcp", tools_count: 12 }, 0)).toMatchObject({
      driver: "mcp",
      tools: 12,
    });
    expect(connectorCard({ ...base, driver: "mcp", tools_count: null }, 0).tools).toBeNull();
  });
  it("counts each workflow once per connector", () => {
    const m = usageBySlug([{ connectors: ["gmail", "gmail", "drive"] }, { connectors: ["gmail"] }]);
    expect(m.get("gmail")).toBe(2);
    expect(m.get("drive")).toBe(1);
  });
  it("sorts reauth before degraded before healthy, then by name", () => {
    const cards = [
      connectorCard({ ...base, display_name: "B" }, 0),
      connectorCard({ ...base, display_name: "A", needs_reauth: true }, 0),
      connectorCard({ ...base, display_name: "C", health_state: "degraded" }, 0),
    ];
    expect(sortCards(cards).map((c) => c.name)).toEqual(["A", "C", "B"]);
  });
  it("test outcome: a warning is unverified, never limited or failed", () => {
    expect(testOutcome({ ok: false }, "healthy")).toBe("failed");
    expect(testOutcome({ ok: true, warning_only: true }, "healthy")).toBe("unverified");
    expect(testOutcome({ ok: false, warning_only: true }, "healthy")).toBe("unverified");
    expect(testOutcome({ ok: true }, "retiring")).toBe("ok");
    expect(testOutcome({ ok: true }, "degraded")).toBe("slow");
    expect(testOutcome({ ok: true }, "healthy")).toBe("ok");
  });
  it("kind follows the driver first, then the sign-in; unauthenticated has none", () => {
    expect(connectorKind({ driver: "mcp", auth_type: "oauth2" })).toBe("mcp");
    expect(connectorKind({ driver: "http", auth_type: "oauth2_client" })).toBe("oauth");
    expect(connectorKind({ driver: "http", auth_type: "bearer" })).toBe("key");
    expect(connectorKind({ driver: "http", auth_type: "none" })).toBeNull();
  });
  it("the collection filters by attention, kind and category and searches name, slug and category", () => {
    const cards = [
      connectorCard({ ...base, driver: "mcp", category: "dev" } as Connector, 0),
      connectorCard(
        {
          ...base,
          id: "c2",
          display_name: "Stripe",
          slug: "stripe",
          driver: "http",
          auth_type: "bearer",
          category: "billing",
          needs_reauth: true,
        } as Connector,
        0,
      ),
    ];
    const config = connectorCollectionConfig(cards, {
      all: "All",
      attention: "Needs you",
      noGroup: "None",
      category: "Category",
      kind: "Kind",
      status: "Status",
      categoryName: (c) => `cat:${c}`,
      kindName: (k) => `kind:${k ?? "none"}`,
      healthName: (h) => `health:${h}`,
    });
    const pass = (id: string) =>
      cards.filter((c) => config.filters.find((f) => f.id === id)?.test(c)).map((c) => c.name);
    expect(config.filters.map((f) => f.id)).toEqual([
      "all",
      "attention",
      "kind-oauth",
      "kind-mcp",
      "kind-key",
      "category-billing",
      "category-dev",
    ]);
    expect(pass("attention")).toEqual(["Stripe"]);
    expect(pass("kind-mcp")).toEqual(["Gmail"]);
    expect(pass("category-billing")).toEqual(["Stripe"]);
    const [, stripe] = cards;
    if (!stripe) throw new Error("missing card");
    expect(config.text(stripe)).toBe("Stripe stripe billing");
    expect(config.groupings.map((g) => [g.id, g.key?.(stripe) ?? null])).toEqual([
      ["none", null],
      ["category", "cat:billing"],
      ["kind", "kind:key"],
      ["status", "health:reauth"],
    ]);
    expect(config.defaultView).toBe("rows");
  });
  it("14-day usage marks a day with an error or denial as failed and an empty day as none", () => {
    const now = new Date("2026-12-05T12:00:00");
    const day = (offset: number) =>
      new Date(new Date("2026-12-05T00:00:00").getTime() - offset * 86_400_000).toISOString();
    const latency = { total: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
    const bucket = (offset: number, success: number, error: number) => ({
      ts: day(offset),
      calls: success + error,
      latency_ms: latency,
      outcomes: { success, denied: 0, error },
    });
    const bars = connectorUsageBars(
      {
        groups: [
          {
            key: { connector_id: "c1" },
            buckets: [bucket(0, 3, 0), bucket(1, 2, 1), bucket(2, 0, 0), bucket(20, 5, 0)],
            totals: {
              calls: { total: 11, by_outcome: { success: 10, denied: 0, error: 1 } },
              latency_ms: latency,
            },
          },
        ],
      },
      now,
    );
    const row = bars.get("c1") ?? [];
    expect(row).toHaveLength(14);
    expect(row.slice(-3)).toEqual(["none", "fail", "success"]);
    expect(row.filter((outcome) => outcome !== "none")).toHaveLength(2);
    expect(connectorUsageBars(undefined, now).size).toBe(0);
  });
  it("the usage window starts at midnight 13 days back", () => {
    const start = new Date(usageWindowStart(new Date("2026-12-05T15:30:00")));
    expect([start.getDate(), start.getHours(), start.getMinutes()]).toEqual([22, 0, 0]);
  });
});
