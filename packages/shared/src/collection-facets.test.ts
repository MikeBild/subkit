import { describe, expect, test } from "bun:test";
import { countFacets, stateFacet } from "./collection-facets.ts";

const rows = [
  { state: "needs", category: "finance" },
  { state: "on", category: "finance" },
  { state: "on", category: "ops" },
  { state: "off", category: "ops" },
  { state: "on", category: null },
];

describe("countFacets", () => {
  test("counts every dimension without filters", () => {
    const counts = countFacets(rows, ["state", "category"], {});
    expect(counts.state).toEqual({ needs: 1, on: 3, off: 1 });
    expect(counts.category).toEqual({ finance: 2, ops: 2 });
  });

  test("each facet ignores its own filter but applies the others", () => {
    const counts = countFacets(rows, ["state", "category"], { state: "on", category: "ops" });
    expect(counts.state).toEqual({ on: 1, off: 1 });
    expect(counts.category).toEqual({ finance: 1, ops: 1 });
  });

  test("weights grouped rows by n", () => {
    const counts = countFacets(
      [
        { source: "heise.de", n: 14 },
        { source: "golem.de", n: 2 },
        { source: null, n: 5 },
      ],
      ["source"],
      {},
    );
    expect(counts.source).toEqual({ "heise.de": 14, "golem.de": 2 });
  });
});

describe("stateFacet", () => {
  test("zero-fills known states and sums all", () => {
    expect(stateFacet({ on: 3, needs: 1 }, ["needs", "on", "off"])).toEqual({
      all: 4,
      needs: 1,
      on: 3,
      off: 0,
    });
  });

  test("ignores values outside the known states", () => {
    expect(stateFacet({ on: 1, strange: 9 }, ["on"])).toEqual({ all: 1, on: 1 });
  });
});
