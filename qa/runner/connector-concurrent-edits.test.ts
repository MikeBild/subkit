import { expect, test } from "bun:test";
import rawCatalog from "../journeys/catalog.json";
import { parseCatalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const catalog = parseCatalog(rawCatalog);
const subject: Subject = {
  kind: "main",
  tag: "v14.11.3-main",
  version: "14.11.3",
  commit: "a".repeat(40),
  engineImage: "fixture",
  artifactSha256: "b".repeat(64),
  assetDigests: {},
};
const id = "integration-connector-disjoint-concurrent-edits-survive";
test("AC-2: targeted main run selects the concurrent connector journey", () => {
  const suites = Object.keys(catalog.suites).filter((name) =>
    selectedCases(catalog, name, subject, [id]).includes(id),
  );
  expect(suites).toHaveLength(1);
});
