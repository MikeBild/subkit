import { describe, expect, test } from "bun:test";
import { type Catalog, parseCatalog } from "./catalog.ts";
import { journeysForTier, suitesRunning, tierOf } from "./plan.ts";

const suite = (cases: string[]) => ({
  kind: "playwright",
  platform: "linux-x64",
  command: ["bash", "run.sh"],
  budgetMinutes: 10,
  subjects: ["main"],
  cases,
});

const catalog: Catalog = parseCatalog({
  schemaVersion: 1,
  product: "MikeBild/subkit",
  suites: { ui: suite(["a-smoke", "b-regression", "c-untagged"]), api: suite(["d-full"]) },
  journeys: [
    { id: "a-smoke", surface: "cockpit", status: "automated", suite: "ui", tier: "smoke" },
    {
      id: "b-regression",
      surface: "cockpit",
      status: "automated",
      suite: "ui",
      tier: "regression",
    },
    { id: "c-untagged", surface: "cockpit", status: "known-failing", suite: "ui", issue: 1 },
    { id: "d-full", surface: "http", status: "automated", suite: "api", tier: "full" },
    { id: "e-planned", surface: "http", status: "spec-only", tier: "smoke" },
  ],
});

describe("journey tiers", () => {
  test("smoke selects only smoke journeys", () => {
    expect(journeysForTier(catalog, "smoke")).toEqual(["a-smoke"]);
  });

  test("each tier includes the lower tiers", () => {
    expect(journeysForTier(catalog, "regression")).toEqual(["a-smoke", "b-regression"]);
    expect(journeysForTier(catalog, "full")).toEqual([
      "a-smoke",
      "b-regression",
      "c-untagged",
      "d-full",
    ]);
  });

  test("a tier narrows an explicit selection of journeys or suites", () => {
    expect(journeysForTier(catalog, "regression", ["ui"])).toEqual(["a-smoke", "b-regression"]);
    expect(journeysForTier(catalog, "full", ["d-full"])).toEqual(["d-full"]);
  });

  test("a named suite without a journey of the tier is dropped", () => {
    const ids = journeysForTier(catalog, "regression", ["ui", "api"]);
    expect(suitesRunning(catalog, ["ui", "api"], ids)).toEqual(["ui"]);
  });

  test("a tier without runnable journeys is an error", () => {
    expect(() => journeysForTier(catalog, "smoke", ["api"])).toThrow(
      "No runnable journey has tier smoke among api",
    );
  });

  test("an unknown tier is rejected", () => {
    expect(() => tierOf("nightly")).toThrow(
      "Unknown tier nightly; use one of smoke, regression, full",
    );
    expect(() =>
      parseCatalog({
        schemaVersion: 1,
        product: "MikeBild/subkit",
        suites: {},
        journeys: [{ id: "x", surface: "http", status: "spec-only", tier: "nightly" }],
      }),
    ).toThrow("x.tier must be one of smoke, regression, full");
  });
});
