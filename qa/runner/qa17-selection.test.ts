import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const ids = [
  "integration-connector-search-by-url-path",
  "integration-connector-search-rejects-overlong-query-and-recovers",
  "integration-description-source-human-filters-authored-connector",
];
for (const id of ids)
  test(`AC-4: selects ${id} alone`, () => {
    expect(
      selectedCases(catalog as Catalog, "launcher-qa17-mcp", { kind: "main" } as Subject, [id]),
    ).toEqual([id]);
  });
