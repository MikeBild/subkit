import { expect, test } from "bun:test";
import { budgetReceipt, marquesasWindow } from "../http-budget/decisions.mjs";

test("AC-1: the date-difference window includes midnight but excludes 09:30 UTC", () => {
  expect(marquesasWindow(new Date("2026-12-31T00:00:00Z")).status).toBe("ready");
  expect(marquesasWindow(new Date("2026-12-31T09:29:59Z")).status).toBe("ready");
  expect(marquesasWindow(new Date("2026-12-31T09:30:00Z"))).toEqual({
    status: "blocked",
    nextWindow: "2027-01-01T00:00:00.000Z",
  });
});
test("AC-5: missing observations and failed log correlation cannot produce a pass", () => {
  expect(budgetReceipt(["one"], null).cases[0]?.status).toBe("inconclusive");
  expect(
    budgetReceipt(["one"], { journeys: [{ id: "one", status: "passed" }], missing: ["trace"] })
      .cases[0]?.status,
  ).toBe("inconclusive");
  expect(
    budgetReceipt(["one"], {
      journeys: [{ id: "one", status: "passed", actual: { used: 1 } }],
      missing: [],
    }).cases[0]?.status,
  ).toBe("passed");
});
test("AC-2: observed product failures retain expected and actual readbacks", () => {
  expect(
    budgetReceipt(["one"], {
      journeys: [{ id: "one", status: "failed", expected: "refund", actual: { used: 1 } }],
      missing: [],
    }).cases[0],
  ).toMatchObject({ status: "failed", expected: "refund", actual: { used: 1 } });
});

test("AC-4: Retry-After matches the reset and refuses a missing or invalid header", async () => {
  const { retryAfterMatches } = await import("../http-budget/decisions.mjs");
  const now = Date.parse("2026-12-12T10:00:00Z");
  expect(retryAfterMatches("3600", "2026-12-12T11:00:00Z", now, now + 1000)).toBe(true);
  for (const header of [null, "", "0", "-1", "NaN", "1.5", "7200"])
    expect(retryAfterMatches(header, "2026-12-12T11:00:00Z", now, now + 1000)).toBe(false);
});

test("AC-5: preflight replaces stale passes and blocks missing Chromium", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(`${tmpdir()}/budget-preflight-`);
  try {
    writeFileSync(
      `${dir}/spec-results.json`,
      JSON.stringify({ cases: [{ id: "one", status: "passed" }] }),
    );
    writeFileSync(`${dir}/result.json`, "stale");
    const child = Bun.spawn(["node", "qa/http-budget/journey.mjs", "--preflight"], {
      env: {
        ...process.env,
        QA_OPERATOR_OUTPUT: dir,
        QA_BUDGET_CASE: "utf8-input",
        QA_BUDGET_IDS: '["one"]',
        QA_CHROMIUM_EXECUTABLE: `${dir}/missing-browser`,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    expect(JSON.parse(readFileSync(`${dir}/spec-results.json`, "utf8")).cases[0]).toMatchObject({
      status: "blocked",
      reason: expect.stringContaining("missing-browser"),
    });
    expect(await Bun.file(`${dir}/result.json`).exists()).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AC-3/4: each request must have its own budget, history and provider delta", async () => {
  const decisions = await import("../http-budget/decisions.mjs");
  expect(decisions.requestEffectsMatch).toBeFunction();
  const before = { usage: 1, receiver: 1, history: [{ id: "old", status: "succeeded" }] };
  const after = {
    usage: 2,
    receiver: 2,
    history: [...before.history, { id: "new", status: "succeeded" }],
  };
  expect(decisions.requestEffectsMatch(before, after, "new")).toBe(true);
  expect(decisions.requestEffectsMatch(before, { ...after, receiver: 3 }, "new")).toBe(false);
  expect(decisions.requestEffectsMatch(before, { ...after, receiver: 1 }, "new")).toBe(false);
  expect(decisions.requestEffectsMatch(before, before, null)).toBe(true);
  expect(decisions.requestEffectsMatch(before, { ...before, history: after.history }, null)).toBe(
    false,
  );
  expect(decisions.requestEffectsMatch(before, { ...before, usage: 0 }, null)).toBe(false);
  expect(decisions.requestEffectsMatch(before, { ...before, receiver: 2 }, null)).toBe(false);
});

test("AC-2: refund observations require failed history and an independently charged caller B", async () => {
  const d = await import("../http-budget/decisions.mjs");
  expect(d.failedHistoryMatches).toBeFunction();
  expect(d.failedHistoryMatches([{ id: "a", status: "failed" }], ["a"])).toBe(true);
  expect(d.failedHistoryMatches([{ id: "a", status: "succeeded" }], ["a"])).toBe(false);
  expect(d.failedHistoryMatches([], ["a"])).toBe(false);
  expect(
    d.failedHistoryMatches(
      [
        { id: "a", status: "failed" },
        { id: "a", status: "failed" },
      ],
      ["a", "b"],
    ),
  ).toBe(false);
  expect(d.budgetMatches({ used: 1, limit: 1 }, 1)).toBe(true);
  expect(d.budgetMatches({ used: 0, limit: 1 }, 1)).toBe(false);
});

test("AC-4: unchanged usage is insufficient unless both budgets prove exhaustion", async () => {
  const d = await import("../http-budget/decisions.mjs");
  expect(d.budgetMatches).toBeFunction();
  expect(d.budgetMatches({ used: 1, limit: 2 }, 1)).toBe(false);
  expect(d.budgetMatches({ used: 1, limit: 1 }, 1)).toBe(true);
});

test("AC-5: absent signed subject produces a selected blocked report", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const dir = mkdtempSync("/tmp/qa7-subject-");
  const id = "api-caller-gets-byte-limit-refusal-before-budget-or-dispatch";
  try {
    const child = Bun.spawn(
      [
        "bun",
        "qa/runner/cli.ts",
        "run",
        "--target",
        "main",
        "--subject",
        dir + "/absent",
        "--only",
        id,
        "--out",
        dir,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    await child.exited;
    expect(await Bun.file(dir + "/reports.json").exists()).toBe(true);
    const reports = JSON.parse(readFileSync(dir + "/reports.json", "utf8"));
    expect(reports.flatMap((r: { cases: unknown[] }) => r.cases)).toEqual([
      { id, status: "blocked", actual: expect.stringContaining("subject") },
    ]);
    expect(reports[0].reason).toContain("subject");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AC-5: missing database and object store prerequisites are explicit blocks", async () => {
  for (const missing of ["database", "object storage"]) {
    const env = {
      ...process.env,
      QA_EXTERNAL_DATABASE_URL: "",
      DATABASE_URL: "",
      QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "",
      PATH: "",
    };
    if (missing === "object storage") env.QA_EXTERNAL_DATABASE_URL = "postgres://unused";
    const child = Bun.spawn([process.execPath, "qa/http-budget/prerequisites.ts"], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    expect(await child.exited).toBe(77);
    expect(output).toContain(missing);
  }
});

test("AC-4: refusal preserves the entire exhausted budget readback", async () => {
  const d = await import("../http-budget/decisions.mjs");
  expect(d.exhaustedBudgetUnchanged).toBeFunction();
  const budget = {
    used: 1,
    limit: 1,
    raw: { usedToday: 1, dailyLimit: 1, day: "2026-12-12", resetsAt: "2026-12-13T00:00:00Z" },
  };
  expect(d.exhaustedBudgetUnchanged(budget, budget)).toBe(true);
  expect(
    d.exhaustedBudgetUnchanged(budget, { ...budget, raw: { ...budget.raw, day: "2026-12-13" } }),
  ).toBe(false);
  expect(d.exhaustedBudgetUnchanged({ ...budget, limit: 2 }, { ...budget, limit: 2 })).toBe(false);
});

test("AC-4: refusal rejects duplicate, replaced, missing and changed history entries", async () => {
  const { requestEffectsMatch } = await import("../http-budget/decisions.mjs");
  const a = { id: "a", status: "failed" },
    b = { id: "b", status: "failed" };
  const state = (history: (typeof a)[]) => ({ usage: 1, receiver: 1, history });
  expect(requestEffectsMatch(state([a, b]), state([b, a]), null)).toBe(true);
  for (const bad of [
    [a, a],
    [b, b],
    [a],
    [a, { ...b, id: "c" }],
    [a, { ...b, status: "succeeded" }],
  ]) {
    expect(requestEffectsMatch(state(bad), state([a, b]), null)).toBe(false);
    expect(requestEffectsMatch(state([a, b]), state(bad), null)).toBe(false);
  }
});

test("AC-5: missing Engine and recovery keep current case diagnostics through CLI serialization", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } = await import("node:fs");
  const dir = mkdtempSync("/tmp/qa7-recovery-");
  const id = "api-caller-gets-byte-limit-refusal-before-budget-or-dispatch";
  const pin = (await Bun.file("qa/coverage/release-pin.json").exists())
    ? readFileSync("qa/coverage/release-pin.json", "utf8")
    : null;
  const subject = {
    kind: "main",
    tag: "v1.0.0-main.aaaaaaaaaaaa",
    version: "1.0.0",
    commit: "a".repeat(40),
    engineImage: "unused",
    artifactSha256: "b".repeat(64),
    assetsDir: dir,
    assetDigests: { engine_linux_x64: "b".repeat(64) },
  };
  const run = async () => {
    const child = Bun.spawn(
      ["bun", "qa/runner/cli.ts", "run", "--subject", dir, "--only", id, "--out", dir + "/out"],
      {
        env: { ...process.env, QA_CHROMIUM_EXECUTABLE: dir + "/missing-browser" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const code = await child.exited;
    return {
      code,
      reports: JSON.parse(readFileSync(dir + "/out/reports.json", "utf8")),
      receipt: (await Bun.file(dir + "/out/spec-results.json").exists())
        ? JSON.parse(readFileSync(dir + "/out/spec-results.json", "utf8"))
        : null,
    };
  };
  try {
    writeFileSync(dir + "/subject-meta.json", JSON.stringify(subject));
    const nested = dir + "/out/http-budget-utf8-input/evidence";
    const unrelated = dir + "/out/http-budget-local-midnight/evidence";
    for (const path of [nested, unrelated]) {
      mkdirSync(path, { recursive: true });
      writeFileSync(
        path + "/spec-results.json",
        JSON.stringify({ cases: [{ id, status: "passed" }] }),
      );
      writeFileSync(path + "/result.json", "previous observation");
    }
    const missing = await run();
    expect(missing.code).toBe(77);
    expect(missing.receipt.cases[0]).toMatchObject({ id, status: "blocked" });
    expect(JSON.stringify(missing.receipt)).toContain("engine_linux_x64");
    expect(await Bun.file(nested + "/result.json").exists()).toBe(false);
    expect(JSON.parse(readFileSync(nested + "/spec-results.json", "utf8")).cases[0]).toMatchObject({
      id,
      status: "blocked",
      actual: expect.stringContaining("engine_linux_x64"),
    });
    expect(JSON.parse(readFileSync(unrelated + "/spec-results.json", "utf8")).cases[0].status).toBe(
      "passed",
    );
    expect(readFileSync(unrelated + "/result.json", "utf8")).toBe("previous observation");
    for (const name of [
      "engine_linux_x64",
      "SHA256SUMS",
      "SHA256SUMS.sig",
      "subject-public-key.pem",
    ])
      writeFileSync(dir + "/" + name, "fixture");
    const recovered = await run();
    expect(recovered.reports[0].cases[0].actual).toContain("missing-browser");
    expect(recovered.receipt.cases[0].actual).toContain("missing-browser");
    expect(JSON.stringify(recovered.receipt)).not.toContain("engine_linux_x64");
  } finally {
    if (pin !== null) writeFileSync("qa/coverage/release-pin.json", pin);
    else rmSync("qa/coverage/release-pin.json", { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AC-4: refusal requires both known failed executions even when both lists omit one", async () => {
  const d = await import("../http-budget/decisions.mjs");
  expect(d.failedRefusalHistoryMatches).toBeFunction();
  const a = { id: "a", status: "failed" },
    b = { id: "b", status: "failed" };
  expect(d.failedRefusalHistoryMatches([a, b], [b, a], ["a", "b"])).toBe(true);
  for (const bad of [
    [],
    [a],
    [b],
    [a, a],
    [a, { ...b, status: "succeeded" }],
    [a, { ...b, id: "c" }],
  ]) {
    expect(d.failedRefusalHistoryMatches(bad, bad, ["a", "b"])).toBe(false);
    expect(d.failedRefusalHistoryMatches([a, b], bad, ["a", "b"])).toBe(false);
    expect(d.failedRefusalHistoryMatches(bad, [a, b], ["a", "b"])).toBe(false);
  }
});
