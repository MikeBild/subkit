import { describe, expect, test } from "bun:test";
import { chartOrigins, originChartSpec } from "./origin-chart-spec";
import type { OriginChart, UsageOrigin } from "./usage-model";

const zero: Record<UsageOrigin, number> = {
  chat: 0,
  authoring: 0,
  summaries: 0,
  reviews: 0,
  knowledge: 0,
  workflowRuns: 0,
  dictation: 0,
  other: 0,
};

const chart = (measure: OriginChart["measure"]): OriginChart => ({
  measure,
  buckets: [
    {
      at: new Date("2026-12-01T00:00:00"),
      values: { ...zero, chat: 2, workflowRuns: 1 },
      total: 3,
    },
    { at: new Date("2026-12-02T00:00:00"), values: { ...zero, chat: 4 }, total: 4 },
  ],
});

const order: UsageOrigin[] = ["workflowRuns", "chat", "authoring"];

describe("the usage origin chart", () => {
  test("keeps only origins with data, in legend order", () => {
    expect(chartOrigins(chart("cost"), order)).toEqual(["workflowRuns", "chat"]);
  });

  test("builds a stacked bar spec with one series per origin and one category per bucket", () => {
    const spec = originChartSpec(chart("cost"), {
      title: "Usage",
      order,
      originName: (origin) => `name:${origin}`,
      bucketLabel: (at) => `${at.getDate()}.`,
      currency: "EUR",
    });
    expect(spec).toEqual({
      type: "bar",
      title: "Usage",
      stacked: true,
      categories: ["1.", "2."],
      series: [
        {
          name: "name:workflowRuns",
          data: [
            { label: "1.", value: 1 },
            { label: "2.", value: 0 },
          ],
        },
        {
          name: "name:chat",
          data: [
            { label: "1.", value: 2 },
            { label: "2.", value: 4 },
          ],
        },
      ],
      format: { style: "currency", currency: "EUR" },
    });
  });

  test("formats tokens as compact numbers", () => {
    const spec = originChartSpec(chart("tokens"), {
      title: "Usage",
      order,
      originName: String,
      bucketLabel: String,
      currency: "EUR",
    });
    expect(spec.format).toEqual({ style: "number", compact: true });
  });
});
