import { describe, expect, test } from "bun:test";
import { ENTITY_KINDS, STEP_ROLES } from "../../../ui/src/lib/flow-vocabulary.ts";
import { STATUS_STATES } from "../../../ui/src/lib/status-vocabulary.ts";
import { VIZ_SAMPLES } from "../../../ui/src/test/viz-samples.ts";
import { COMPONENT_FALLBACK } from "../cards/fallback.ts";
import { SAMPLE_DASHBOARD } from "../cards/viz-samples.ts";
import { CHART_TYPES, ChartDataSchema, VIZ_LIMITS } from "./chart.ts";
import { catalogDefinition, catalogInstructions } from "./instructions.ts";
import { SUBKIT_COMPONENTS } from "./subkit.ts";
import {
  DashboardDataSchema,
  ENTITY_KIND_NAMES,
  GraphDataSchema,
  MeterSchema,
  ROLE_NAMES,
  STATUS_NAMES,
  StatSchema,
  TimelineDataSchema,
} from "./viz.ts";

const bar = (series: number, points: number) => ({
  type: "bar",
  title: "t",
  categories: Array.from({ length: points }, (_, i) => `c${i}`),
  series: Array.from({ length: series }, (_, s) => ({
    name: `s${s}`,
    data: Array.from({ length: points }, (_, i) => ({ label: `c${i}`, value: i })),
  })),
});

describe("vocabulary drift", () => {
  test("the catalog icon, role and status names equal the UI vocabularies", () => {
    expect([...ENTITY_KIND_NAMES]).toEqual([...ENTITY_KINDS]);
    expect([...ROLE_NAMES]).toEqual([...STEP_ROLES]);
    expect([...STATUS_NAMES]).toEqual([...STATUS_STATES]);
  });
});

describe("chart schema", () => {
  test("every sample type parses and the type list is complete", () => {
    for (const spec of Object.values(VIZ_SAMPLES))
      expect(ChartDataSchema.safeParse(spec).success).toBe(true);
    expect(new Set(Object.values(VIZ_SAMPLES).map((spec) => spec.type))).toEqual(
      new Set(CHART_TYPES),
    );
  });

  test("older payloads still parse", () => {
    expect(
      ChartDataSchema.safeParse({ type: "pie", title: "p", segments: [{ label: "a", value: 1 }] })
        .success,
    ).toBe(true);
    expect(ChartDataSchema.safeParse({ ...bar(1, 3), type: "line", xLabel: "x" }).success).toBe(
      true,
    );
  });

  test("caps series, points and the validated palette sizes", () => {
    expect(ChartDataSchema.safeParse(bar(VIZ_LIMITS.series, 10)).success).toBe(true);
    expect(ChartDataSchema.safeParse(bar(VIZ_LIMITS.series + 1, 10)).success).toBe(false);
    expect(ChartDataSchema.safeParse(bar(6, 500)).success).toBe(true);
    expect(ChartDataSchema.safeParse(bar(1, 501)).success).toBe(false);
    const scatter = {
      ...VIZ_SAMPLES.scatter,
      series: [...VIZ_SAMPLES.scatter.series, ...VIZ_SAMPLES.scatter.series],
    };
    expect(ChartDataSchema.safeParse(scatter).success).toBe(false);
    const funnel = {
      ...VIZ_SAMPLES.funnel,
      stages: [...VIZ_SAMPLES.funnel.stages, { label: "x", value: 1 }],
    };
    expect(ChartDataSchema.safeParse(funnel).success).toBe(false);
  });

  test("a heatmap needs one cell per column in every row", () => {
    const heatmap = { ...VIZ_SAMPLES.heatmap, values: VIZ_SAMPLES.heatmap.values.slice(1) };
    expect(ChartDataSchema.safeParse(heatmap).success).toBe(false);
  });

  test("formats are a closed set and currency codes are ISO", () => {
    const pie = { type: "pie", title: "p", segments: [{ label: "a", value: 1 }] };
    expect(
      ChartDataSchema.safeParse({ ...pie, format: { style: "currency", currency: "EUR" } }).success,
    ).toBe(true);
    expect(
      ChartDataSchema.safeParse({ ...pie, format: { style: "currency", currency: "euro" } })
        .success,
    ).toBe(false);
    expect(ChartDataSchema.safeParse({ ...pie, format: { style: "money" } }).success).toBe(false);
  });
});

describe("figures", () => {
  test("stats and meters validate their numbers", () => {
    expect(StatSchema.safeParse({ label: "Runs", value: null }).success).toBe(true);
    expect(StatSchema.safeParse({ label: "", value: 1 }).success).toBe(false);
    expect(MeterSchema.safeParse({ label: "Budget", value: 3, max: 0 }).success).toBe(false);
    expect(
      MeterSchema.safeParse({ label: "Budget", value: 3, max: 5, kind: "progress" }).success,
    ).toBe(true);
  });

  test("a graph references only its own unique nodes", () => {
    const nodes = [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ];
    expect(GraphDataSchema.safeParse({ nodes, edges: [{ from: "a", to: "b" }] }).success).toBe(
      true,
    );
    expect(GraphDataSchema.safeParse({ nodes, edges: [{ from: "a", to: "z" }] }).success).toBe(
      false,
    );
    expect(GraphDataSchema.safeParse({ nodes: [...nodes, nodes[0]], edges: [] }).success).toBe(
      false,
    );
    const many = Array.from({ length: 41 }, (_, i) => ({ id: `n${i}`, label: "n" }));
    expect(GraphDataSchema.safeParse({ nodes: many, edges: [] }).success).toBe(false);
  });

  test("timeline spans end after they start and use at most 20 lanes", () => {
    const span = (lane: string, start: string, end: string) => ({
      id: lane + start,
      lane,
      label: "r",
      start,
      end,
    });
    expect(
      TimelineDataSchema.safeParse({
        spans: [span("a", "2026-12-04T10:00:00Z", "2026-12-04T09:00:00Z")],
      }).success,
    ).toBe(false);
    const lanes = Array.from({ length: 21 }, (_, i) =>
      span(`l${i}`, "2026-12-04T09:00:00Z", "2026-12-04T10:00:00Z"),
    );
    expect(TimelineDataSchema.safeParse({ spans: lanes }).success).toBe(false);
    expect(
      TimelineDataSchema.safeParse({
        events: [{ id: "e", at: "2026-12-04T09:00:00Z", label: "Deploy" }],
      }).success,
    ).toBe(true);
  });

  test("a dashboard holds 1 to 12 tiles", () => {
    expect(DashboardDataSchema.safeParse(SAMPLE_DASHBOARD).success).toBe(true);
    expect(DashboardDataSchema.safeParse({ tiles: [] }).success).toBe(false);
    const tiles = Array.from({ length: 13 }, () => SAMPLE_DASHBOARD.tiles[7]);
    expect(DashboardDataSchema.safeParse({ tiles }).success).toBe(false);
  });
});

describe("catalog", () => {
  test("every component has a fallback level and appears in the instructions", () => {
    const text = catalogInstructions();
    for (const component of SUBKIT_COMPONENTS) {
      expect(COMPONENT_FALLBACK[component.name]).toBeDefined();
      expect(text).toContain(`\`${component.name}\``);
    }
    expect(text).toContain("no second y-axis");
    expect(text).toContain("Mermaid");
  });

  test("the definition carries the chart limits as JSON Schema", () => {
    const definition = catalogDefinition();
    const components = definition.components as Record<string, unknown>;
    for (const name of ["StatTile", "Meter", "Graph", "Timeline", "Dashboard", "KindIcon"])
      expect(components[name]).toBeDefined();
    expect(JSON.stringify(components.Chart)).toContain('"maxItems":6');
  });
});
