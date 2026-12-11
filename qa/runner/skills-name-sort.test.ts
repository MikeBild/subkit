import { expect, test } from "bun:test";
import rawCatalog from "../journeys/catalog.json";
import { parseCatalog } from "./core/catalog.ts";
import { selectSuites } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const catalog = parseCatalog(rawCatalog);
const id = "cockpit-skills-inventory-name-sort-b";
const historicalSuite = "launcher-cockpit-skills-name-sort-v14-9-2";
const subject = (kind: "main" | "release", tag: string) => ({ kind, tag }) as Subject;

for (const target of [
  subject("main", "v14.11.1-main.123456789abc"),
  subject("release", "v14.11.1"),
  subject("release", "v14.9.3"),
  subject("main", "v14.9.2"),
]) {
  test(`bug #1354: ${target.kind} ${target.tag} cannot schedule historical sorting`, () => {
    for (const only of [undefined, [id], [historicalSuite]]) {
      const planned = selectSuites(catalog, { platform: "linux-x64", subject: target, only });
      expect(planned.flatMap((entry) => entry.suite.cases)).not.toContain(id);
    }
  });
}

test("bug #1354: signed v14.9.2 selects sorting alone without changing neighboring coverage", () => {
  const planned = selectSuites(catalog, {
    platform: "linux-x64",
    subject: subject("release", "v14.9.2"),
    only: [id],
  });
  expect(planned.map((entry) => entry.name)).toEqual([historicalSuite]);
  expect(planned.flatMap((entry) => entry.suite.cases)).toEqual([id]);
  expect(catalog.suites["launcher-cockpit-skills-inventory-b"]!.cases).toEqual([
    "cockpit-skills-category-inventory-filter-b",
    "cockpit-skills-inventory-column-toggle-b",
    "cockpit-skills-inventory-reopen-detail-b",
    "cockpit-skills-status-inventory-group-b",
    "cockpit-skills-unicode-inventory-search-b",
  ]);
});

test("historical pin rejects catalogs that also target main or use a floating tag", () => {
  const suite = catalog.suites[historicalSuite]!;
  for (const change of [
    { subjects: ["main", "release"] },
    { releaseTag: "latest" },
    { releaseTag: 1492 },
  ]) {
    expect(() =>
      parseCatalog({
        ...catalog,
        suites: { ...catalog.suites, [historicalSuite]: { ...suite, ...change } },
      }),
    ).toThrow();
  }
});
