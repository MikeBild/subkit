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

test("bug #1354: evidence checksums detect changes to the historical verdict module", async () => {
  const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } =
    await import("node:fs");
  const { dirname, join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createHash } = await import("node:crypto");
  const suite = "qa/exploratory/cockpit-skills-inventory-b";
  const dir = mkdtempSync(join(process.env.SOFAKIT_WORK ?? tmpdir(), "sort-checksum-"));
  try {
    for (const file of [
      `${suite}/local.sh`,
      `${suite}/journey.mjs`,
      `${suite}/cases.mjs`,
      "qa/exploratory/package18-recipes/verify-log.py",
      "qa/release.py",
      "qa/release-public-key.pem",
      "qa/release-pin.sh",
      "qa/provider-suites/compose-teardown.sh",
    ]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      copyFileSync(file, join(dir, file));
    }
    // Execute the launcher's manifest operation without starting its Docker/release setup.
    const command = readFileSync(`${suite}/local.sh`, "utf8")
      .split("\n")
      .find((line) => line.startsWith("sha256sum "));
    if (!command) throw new Error("Launcher has no checksum operation");
    const generated = Bun.spawnSync(["bash", "-eu", "-c", command], {
      cwd: dir,
      env: { ...process.env, QA_RESULTS: dir },
    });
    expect(generated.exitCode).toBe(0);
    const verify = () => Bun.spawnSync(["sha256sum", "-c", "harness.sha256"], { cwd: dir });
    expect(verify().exitCode).toBe(0);
    const modulePath = join(dir, suite, "cases.mjs");
    const original = readFileSync(modulePath);
    writeFileSync(modulePath, Buffer.concat([original, Buffer.from("\n// tampered\n")]));
    const tampered = verify();
    expect(tampered.exitCode).not.toBe(0);
    expect(tampered.stdout.toString()).toContain(`${suite}/cases.mjs: FAILED`);
    const digest = createHash("sha256").update(original).digest("hex");
    expect(readFileSync(join(dir, "harness.sha256"), "utf8")).toContain(
      `${digest}  ${suite}/cases.mjs`,
    );
    writeFileSync(modulePath, original);
    expect(verify().exitCode).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
