import { expect, test } from "bun:test";

const { assertNameReversal, casesForRun, verdictFor } = await import(
  new URL("../exploratory/cockpit-skills-inventory-b/cases.mjs", import.meta.url).href
);

const sort = "cockpit-skills-inventory-name-sort-b";
test("current inventory omits both historical cases and exact release permits either alone", () => {
  const commit = "8f1eaa8d8caf7671ab16fe754e8074979c65807a";
  const toggle = "cockpit-skills-inventory-column-toggle-b";
  expect(casesForRun(undefined, "v14.11.1")).not.toContain(sort);
  expect(casesForRun(undefined, "v14.11.1")).not.toContain(toggle);
  expect(casesForRun(undefined, "v14.11.1")).toHaveLength(4);
  for (const id of [sort, toggle]) {
    expect(casesForRun([id], "v14.9.2", commit)).toEqual([id]);
    expect(() => casesForRun([id], "v14.11.1", commit)).toThrow();
    expect(() => casesForRun([id], "v14.9.2", "0".repeat(40))).toThrow();
  }
  expect(casesForRun([sort, toggle], "v14.9.2", commit)).toEqual([sort, toggle]);
  for (const ids of [[], [sort, sort], ["unknown"]]) {
    expect(() => casesForRun(ids, "v14.9.2", commit)).toThrow();
  }
});
test("historical single-case receipt requires its exact passing attempt", () => {
  expect(verdictFor([sort], [{ id: sort, status: "passed" }])).toBe("passed");
  expect(verdictFor([sort], [])).toBe("inconclusive");
  expect(verdictFor([sort], [{ id: "other", status: "passed" }])).toBe("inconclusive");
  expect(verdictFor([sort], [{ id: sort, status: "inconclusive" }])).toBe("inconclusive");
  expect(verdictFor([sort], [{ id: sort, status: "failed" }])).toBe("failed");
});
test("sorting requires reversed alphabetical fixture names with identical membership", () => {
  const titles = ["Amber inventory notes", "Blue inventory notes"];
  expect(() => assertNameReversal(titles, [...titles].reverse(), titles)).not.toThrow();
  expect(() => assertNameReversal([...titles].reverse(), titles, titles)).not.toThrow();
  for (const [first, second] of [
    [titles, titles],
    [[], []],
    [
      ["Other", "Wrong"],
      ["Wrong", "Other"],
    ],
    [titles, [titles[1]]],
    [
      [titles[0], titles[0]],
      [titles[0], titles[0]],
    ],
  ]) {
    expect(() => assertNameReversal(first, second, titles)).toThrow();
  }
});

test("failed HTTP log correlation cannot become a passing historical receipt", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(process.env.SOFAKIT_WORK ?? tmpdir(), "sort-receipt-"));
  try {
    const attempts = [{ id: sort, status: "passed" }];
    writeFileSync(
      join(dir, "attempt.json"),
      JSON.stringify({
        started: "2026-12-11T00:00:00Z",
        finished: "2026-12-11T00:00:02Z",
        attempts,
        verdict_before_log_check: verdictFor([sort], attempts),
        http: [{ method: "GET", path: "/v1/skills", status: 200 }],
      }),
    );
    for (const complete of [false, true]) {
      writeFileSync(
        join(dir, "engine.raw"),
        complete
          ? `${JSON.stringify({
              ts: "2026-12-11T00:00:01Z",
              action: "request.completed",
              method: "GET",
              path: "/v1/skills",
              status: 200,
            })}\n`
          : "",
      );
      const run = Bun.spawnSync([
        "python3",
        "qa/exploratory/package18-recipes/verify-log.py",
        join(dir, "engine.raw"),
        dir,
      ]);
      expect(run.exitCode).toBe(0);
      const receipt = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
      expect(receipt.status).toBe(complete ? "passed" : "inconclusive");
      expect(receipt.engine_log_missing).toHaveLength(complete ? 0 : 1);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
