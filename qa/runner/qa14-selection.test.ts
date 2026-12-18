import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const ids = [
  "integration-connector-invalid-environment-filter-recovers",
  "integration-connector-name-order-ignores-case",
  "integration-connector-offset-past-last-retains-filtered-total",
];
for (const id of ids)
  test(`AC-4: selects ${id} alone`, () => {
    expect(
      selectedCases(catalog as Catalog, "launcher-qa14-mcp", { kind: "main" } as Subject, [id]),
    ).toEqual([id]);
  });
