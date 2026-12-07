import { describe, expect, test } from "bun:test";
import {
  calendarCells,
  chartStats,
  deltaOf,
  deltaTone,
  foldSegments,
  formatVizDate,
  formatVizValue,
  histogramBins,
  isEmptyChart,
  meterLevel,
  meterRatio,
  seqStep,
  seriesColor,
  VIZ_COLOR,
  vizFormatter,
} from "@ui/lib/viz";
import { sparklinePoints } from "@ui/molecules/charts";
import { funnelShares } from "@ui/molecules/funnel-bars";
import { VIZ_SAMPLES } from "./viz-samples";

const nbsp = (text: string) => text.replace(/[  ]/g, " ");

describe("formatVizValue", () => {
  test("formats numbers by locale with the unit after a no-break space", () => {
    expect(nbsp(formatVizValue(1284, "de", { unit: "runs" }))).toBe("1.284 runs");
    expect(formatVizValue(1284, "en")).toBe("1,284");
    expect(formatVizValue(3.14567, "en")).toBe("3.15");
  });

  test("compacts large values on axes only", () => {
    expect(formatVizValue(42000, "en", {}, true)).toBe("42K");
    expect(nbsp(formatVizValue(42000, "de", {}, true))).toBe("42.000");
    expect(formatVizValue(4200, "en", {}, true)).toBe("4,200");
  });

  test("formats currency, percent and duration", () => {
    expect(
      nbsp(formatVizValue(42.5, "de", { format: { style: "currency", currency: "EUR" } })),
    ).toBe("42,50 €");
    expect(formatVizValue(42.5, "en", { format: { style: "currency", currency: "USD" } })).toBe(
      "$42.50",
    );
    expect(nbsp(formatVizValue(42, "de", { format: { style: "percent" } }))).toBe("42 %");
    expect(formatVizValue(42, "en", { format: { style: "percent" } })).toBe("42%");
    expect(formatVizValue(350, "en", { format: { style: "duration" } })).toBe("350 ms");
    expect(formatVizValue(1830, "en", { format: { style: "duration" } })).toBe("1.8 sec");
    expect(formatVizValue(Number.NaN, "en")).toBe("–");
  });

  test("formats ISO dates without shifting the day", () => {
    expect(formatVizDate("2026-12-05", "de")).toBe("5. Dez.");
    expect(formatVizDate("2026-12-05", "en", true)).toBe("Dec 5, 2026");
    expect(formatVizDate("not a date", "en")).toBe("not a date");
  });
});

describe("palette", () => {
  test("colour follows the series index and wraps only past the six slots", () => {
    expect(seriesColor(0)).toBe("var(--viz-1)");
    expect(seriesColor(5)).toBe("var(--viz-6)");
    expect(VIZ_COLOR).toHaveLength(6);
  });

  test("folding keeps the slot of every kept segment and greys the rest", () => {
    const points = Array.from({ length: 8 }, (_, i) => ({ label: `s${i}`, value: 10 - i }));
    const folded = foldSegments(points, "Other");
    expect(folded).toHaveLength(6);
    expect(folded.slice(0, 5).map((p) => p.slot)).toEqual([0, 1, 2, 3, 4]);
    expect(folded[5]).toEqual({ label: "Other", value: 5 + 4 + 3, slot: null });
    expect(foldSegments(points.slice(0, 3), "Other").map((p) => p.slot)).toEqual([0, 1, 2]);
  });
});

describe("chart statistics", () => {
  test("finds extremes across every series", () => {
    const stats = chartStats(VIZ_SAMPLES.bar);
    expect(stats.count).toBe(12);
    expect(stats.series).toBe(2);
    expect(stats.max).toEqual({ series: "Succeeded", label: "Jun", value: 210 });
    expect(stats.min).toEqual({ series: "Failed", label: "May", value: 4 });
  });

  test("ignores empty heatmap cells and reports empty charts", () => {
    expect(chartStats(VIZ_SAMPLES.heatmap).count).toBe(5 * 24);
    expect(isEmptyChart({ ...VIZ_SAMPLES.bar, series: [] })).toBe(true);
    expect(isEmptyChart(VIZ_SAMPLES.funnel)).toBe(false);
  });
});

describe("histogramBins", () => {
  test("covers every value exactly once", () => {
    const bins = histogramBins([1, 2, 2, 3, 4, 5, 9, 10], 3);
    expect(bins).toHaveLength(3);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(8);
    expect(bins[0]?.from).toBe(1);
    expect(bins[2]?.to).toBe(10);
  });

  test("handles a constant series and no data", () => {
    expect(histogramBins([5, 5, 5])).toEqual([{ from: 5, to: 5, count: 3 }]);
    expect(histogramBins([])).toEqual([]);
  });

  test("clamps the bin count", () => {
    const values = Array.from({ length: 100 }, (_, i) => i);
    expect(histogramBins(values, 1)).toHaveLength(3);
    expect(histogramBins(values, 400)).toHaveLength(40);
  });
});

describe("sequential steps and calendar", () => {
  test("maps values onto five steps and keeps zero and gaps neutral", () => {
    expect(seqStep(null, 0, 10)).toBe(0);
    expect(seqStep(0, 0, 10)).toBe(0);
    expect(seqStep(1, 0, 10)).toBe(1);
    expect(seqStep(10, 0, 10)).toBe(5);
    expect(seqStep(5, 5, 5)).toBe(5);
  });

  test("lays days out in Monday-first weeks", () => {
    const cells = calendarCells([
      { date: "2026-12-02", value: 3 },
      { date: "2026-12-07", value: 1 },
    ]);
    expect(cells[0]).toEqual({ date: "2026-11-30", value: null, week: 0, weekday: 0 });
    expect(cells.find((c) => c.date === "2026-12-02")).toMatchObject({ value: 3, weekday: 2 });
    expect(cells.find((c) => c.date === "2026-12-07")).toMatchObject({ week: 1, weekday: 0 });
    expect(calendarCells([])).toEqual([]);
  });
});

describe("delta and meter", () => {
  test("delta direction and tone depend on whether up is good", () => {
    expect(deltaOf(120, 100)).toEqual({ change: 20, ratio: 20, direction: "up" });
    expect(deltaOf(5, 0)?.ratio).toBeNull();
    expect(deltaOf(null, 1)).toBeNull();
    expect(deltaTone("up")).toBe("good");
    expect(deltaTone("up", "down")).toBe("bad");
    expect(deltaTone("flat")).toBe("neutral");
    expect(deltaTone("down", "neutral")).toBe("neutral");
  });

  test("meter levels default to 80 % and 100 % of the limit", () => {
    expect(meterLevel(50, 100)).toBe("ok");
    expect(meterLevel(80, 100)).toBe("warning");
    expect(meterLevel(120, 100)).toBe("danger");
    expect(meterLevel(30, 100, { warning: 25 })).toBe("warning");
    expect(meterRatio(150, 100)).toBe(1);
    expect(meterRatio(1, 0)).toBe(0);
  });
});

describe("small figures", () => {
  test("a sparkline survives one point and flat data", () => {
    expect(sparklinePoints([4], 120, 32)).toEqual([[120, 16]]);
    expect(sparklinePoints([2, 2], 120, 32)).toEqual([
      [0, 16],
      [120, 16],
    ]);
    expect(sparklinePoints([], 120, 32)).toEqual([]);
  });

  test("funnel shares are relative to the first stage and the previous step", () => {
    expect(funnelShares([200, 100, 25])).toEqual([
      { width: 1, conversion: null },
      { width: 0.5, conversion: 50 },
      { width: 0.125, conversion: 25 },
    ]);
  });
});

describe("shared formatter", () => {
  test("compacts only when every value is large, so pairs read alike", () => {
    const pair = vizFormatter([9200, 10000], "en");
    expect([pair(9200), pair(10000)]).toEqual(["9,200", "10,000"]);
    const big = vizFormatter([38000, 50000], "en");
    expect([big(38000), big(50000)]).toEqual(["38K", "50K"]);
  });
});
