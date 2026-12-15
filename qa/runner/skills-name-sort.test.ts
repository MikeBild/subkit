import { expect, test } from "bun:test";
import rawCatalog from "../journeys/catalog.json";
import { parseCatalog } from "./core/catalog.ts";
import { selectedCases, selectSuites } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const catalog = parseCatalog(rawCatalog);
const id = "cockpit-skills-inventory-name-sort-b";
const historicalSuite = "launcher-cockpit-skills-inventory-b";
const subject = (kind: "main" | "release", tag: string) =>
  ({ kind, tag, commit: "8f1eaa8d8caf7671ab16fe754e8074979c65807a" }) as Subject;

for (const target of [
  subject("main", "v14.11.1-main.123456789abc"),
  subject("release", "v14.11.1"),
  subject("release", "v14.9.3"),
  subject("main", "v14.9.2"),
]) {
  test(`bug #1354: ${target.kind} ${target.tag} cannot schedule historical sorting`, () => {
    for (const only of [undefined, [id], [historicalSuite]]) {
      const planned = selectSuites(catalog, { platform: "linux-x64", subject: target, only });
      expect(
        planned.flatMap((entry) => selectedCases(catalog, entry.name, target, only)),
      ).not.toContain(id);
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
  expect(selectedCases(catalog, historicalSuite, subject("release", "v14.9.2"), [id])).toEqual([
    id,
  ]);
  expect(selectedCases(catalog, historicalSuite, subject("main", "v14.10.0"))).toEqual([
    "cockpit-skills-category-inventory-filter-b",
    "cockpit-skills-inventory-reopen-detail-b",
    "cockpit-skills-status-inventory-group-b",
    "cockpit-skills-unicode-inventory-search-b",
  ]);
});

test("historical pin rejects malformed release targets", () => {
  for (const releaseTarget of [
    { tag: "latest", commit: "a".repeat(40) },
    { tag: "v14.9.2", commit: "short" },
    { tag: 1492, commit: "a".repeat(40) },
  ]) {
    expect(() =>
      parseCatalog({
        ...catalog,
        journeys: catalog.journeys.map((journey) =>
          journey.id === id ? { ...journey, releaseTarget } : journey,
        ),
      }),
    ).toThrow();
  }
});
