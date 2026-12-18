import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const ids = [
  "integration-disabled-connectors-excluded-from-unhealthy-inventory",
  "integration-environment-filter-selects-independent-mcp-detail",
  "knowledge-mcp-reader-matches-category-to-http-catalog",
  "mcp-app-budget-day-follows-assistant-timezone",
];
for (const id of ids)
  test(`AC-5: selects ${id} alone`, () => {
    expect(
      selectedCases(catalog as Catalog, "launcher-qa14473-mcp", { kind: "main" } as Subject, [id]),
    ).toEqual([id]);
  });
