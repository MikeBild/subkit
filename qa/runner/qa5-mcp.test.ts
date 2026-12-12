import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const ids = [
  "branding-member-fetches-mcp-logo-without-inline-metadata-bytes",
  "chat-mcp-review-keeps-selection-after-http-followup",
  "integration-catalog-category-counts-cover-full-inventory",
  "integration-connector-description-search-reconciles-mcp-detail",
];
for (const id of ids)
  test(`AC-5: selects ${id} alone on main`, () => {
    expect(
      selectedCases(catalog as Catalog, "launcher-qa5-mcp", { kind: "main" } as Subject, [id]),
    ).toEqual([id]);
  });
