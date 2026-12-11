import { expect, test } from "bun:test";
import rawCatalog from "../../journeys/catalog.json";
import { runSuites } from "../app/run.ts";
import { parseCatalog } from "./catalog.ts";
import { selectSuites } from "./plan.ts";
import type { Subject } from "./subject.ts";

const catalog = parseCatalog(rawCatalog);
const suite = "launcher-cockpit-skills-inventory-b";
const historical = [
  "cockpit-skills-inventory-column-toggle-b",
  "cockpit-skills-inventory-name-sort-b",
];
const current = [
  "cockpit-skills-category-inventory-filter-b",
  "cockpit-skills-inventory-reopen-detail-b",
  "cockpit-skills-status-inventory-group-b",
  "cockpit-skills-unicode-inventory-search-b",
];
const release: Subject = {
  kind: "release",
  tag: "v14.9.2",
  version: "14.9.2",
  commit: "8f1eaa8d8caf7671ab16fe754e8074979c65807a",
  engineImage: "signed-image",
  artifactSha256: "a".repeat(64),
  assetDigests: {},
};
const targets: Subject[] = [
  { ...release, kind: "main" },
  { ...release, tag: "v14.10.0" },
  { ...release, tag: "v14.9.20" },
  { ...release, tag: "v14.9.2-rc.1" },
  { ...release, commit: "b".repeat(40) },
];
for (const subject of targets) {
  test(`bug #1355: direct historical selection excludes ${subject.kind} ${subject.tag} ${subject.commit}`, () => {
    for (const id of historical)
      expect(selectSuites(catalog, { platform: "linux-x64", subject, only: [id] })).toEqual([]);
  });
}
test("signed v14.9.2 selection retains both historical cases", () => {
  for (const id of historical)
    expect(
      selectSuites(catalog, { platform: "linux-x64", subject: release, only: [id] }).map(
        (x) => x.name,
      ),
    ).toEqual([suite]);
});
for (const only of [undefined, [suite], historical, [historical[0]!, current[0]!]]) {
  test(`bug #1355: execution excludes historical cases for current target with ${JSON.stringify(only)}`, async () => {
    const seen: string[] = [];
    const reports = await runSuites(
      {
        repo: "MikeBild/subkit",
        catalog,
        catalogVersion: "test",
        suites: [suite],
        subject: targets[0]!,
        subjectEnv: {},
        trigger: "manual",
        occurrence: "test",
        runnerRevision: "c".repeat(40),
        runUrl: "https://example.test",
        attemptId: "test",
        workDir: "/unused",
        root: "/unused",
        platform: "linux-x64",
        ...(only ? { only } : {}),
      },
      {
        github: null,
        sofakit: null,
        log: () => {},
        execute: async (_name, definition, context) => {
          const ids = context.only ?? definition.cases;
          seen.push(...ids);
          return {
            evidenceDir: "/unused",
            logPath: "/unused",
            run: {
              exitCode: 0,
              timedOut: false,
              cleanupVerified: true,
              receipt: {
                status: "passed",
                engine_log_missing: [],
                attempts: ids.map((id) => ({ id, status: "passed" })),
              },
            },
          };
        },
      },
    );
    const expected = only === historical ? [] : only?.length === 2 ? [current[0]!] : current;
    expect(seen.sort()).toEqual([...expected].sort());
    expect(reports.flatMap((r) => r.cases.map((c) => c.id)).sort()).toEqual([...expected].sort());
  });
}

test("historical execution retains both cases on the exact release", async () => {
  const reports = await runSuites(
    {
      repo: "MikeBild/subkit",
      catalog,
      catalogVersion: "test",
      suites: [suite],
      subject: release,
      subjectEnv: {},
      trigger: "manual",
      occurrence: "test",
      runnerRevision: "c".repeat(40),
      runUrl: "https://example.test",
      attemptId: "test",
      workDir: "/unused",
      root: "/unused",
      platform: "linux-x64",
      only: historical,
    },
    {
      github: null,
      sofakit: null,
      log: () => {},
      execute: async (_name, _definition, context) => ({
        evidenceDir: "/unused",
        logPath: "/unused",
        run: {
          exitCode: 0,
          timedOut: false,
          cleanupVerified: true,
          receipt: {
            status: "passed",
            engine_log_missing: [],
            attempts: context.only?.map((id) => ({ id, status: "passed" })),
          },
        },
      }),
    },
  );
  expect(reports[0]?.outcome).toBe("passed");
  expect(reports[0]?.cases.map((c) => c.id).sort()).toEqual([...historical].sort());
});
