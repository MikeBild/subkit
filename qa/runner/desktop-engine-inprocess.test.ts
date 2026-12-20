import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  exitCodeOf,
  JOURNEYS,
  judge,
  planSource,
  receipt,
  SUITE,
} from "../desktop-engine-inprocess/core.ts";
import { assessSuite, casesFrom } from "./core/outcome.ts";

const ROOT = join(import.meta.dir, "../..");
const HEAD = "a".repeat(40);
const TAG = "b".repeat(40);
const catalog = JSON.parse(readFileSync(join(ROOT, "qa/journeys/catalog.json"), "utf8")) as {
  suites: Record<string, { kind: string; command: string[]; cases: string[]; subjects: string[] }>;
  journeys: { id: string; status: string; suite?: string; source?: { path: string } }[];
};

describe("desktop-engine-inprocess source plan", () => {
  test("main runs in the checkout at the subject commit", () => {
    expect(planSource({ subject: "main", product_commit: HEAD }, HEAD)).toEqual({
      kind: "checkout",
    });
  });

  test("a release runs in a worktree of its tagged commit", () => {
    expect(planSource({ subject: "release", product_commit: TAG }, HEAD)).toEqual({
      kind: "worktree",
      commit: TAG,
    });
  });

  test("a main subject from another commit is refused instead of judged on the wrong source", () => {
    expect(planSource({ subject: "main", product_commit: TAG }, HEAD).kind).toBe("missing");
  });

  test("no git checkout or no subject commit means the environment cannot run the suite", () => {
    expect(planSource({ subject: "main", product_commit: HEAD }, null).kind).toBe("missing");
    expect(planSource(null, HEAD).kind).toBe("missing");
    expect(planSource({ subject: "release", product_commit: "v1.2.3" }, HEAD).kind).toBe("missing");
  });
});

describe("desktop-engine-inprocess verdicts", () => {
  test("a journey passes only when every readback held", () => {
    expect(judge("j", "x", [{ name: "a", ok: true, observed: "1" }]).status).toBe("passed");
    const failed = judge("j", "browser_open offered", [
      { name: "palette", ok: false, observed: '["files_list"]' },
      { name: "row", ok: true, observed: "[]" },
    ]);
    expect(failed).toMatchObject({
      status: "failed",
      expected: "browser_open offered",
      actual: 'palette: ["files_list"]',
    });
  });

  test("a journey without any observation is not a pass", () => {
    expect(judge("j", "x", []).status).toBe("failed");
  });

  test("the receipt has one verdict per journey and the runner judges it", () => {
    const body = receipt(
      JOURNEYS,
      [
        { id: JOURNEYS[0], status: "passed", observed: [] },
        { id: JOURNEYS[1], status: "failed", expected: "e", actual: "a", observed: [] },
      ],
      "no verdict",
    );
    expect(body.cases.map((row) => row.id)).toEqual([...JOURNEYS]);
    expect(body.cases[2]).toEqual({ id: JOURNEYS[2], status: "blocked", actual: "no verdict" });
    const { cases } = casesFrom("receipt", body);
    expect(cases.find((row) => row.id === JOURNEYS[1])).toMatchObject({
      status: "failed",
      expected: "e",
      actual: "a",
    });
    expect(exitCodeOf(body.cases)).toBe(0);
  });

  test("an environment that cannot run the suite exits 77 and the runner reports blocked", () => {
    const body = receipt(JOURNEYS, [], "DATABASE_URL is not set");
    expect(exitCodeOf(body.cases)).toBe(77);
    const suite = catalog.suites[SUITE] as unknown as Parameters<typeof assessSuite>[0];
    const result = assessSuite(suite, {
      exitCode: 77,
      timedOut: false,
      receipt: body,
      cleanupVerified: true,
      evidenceComplete: true,
    });
    expect(result.outcome).toBe("blocked");
    expect(result.cases.every((row) => row.status === "blocked")).toBe(true);
  });
});

describe("desktop-engine-inprocess catalog registration", () => {
  test("AC-1..AC-4: the four desktop chat journeys are automated in the in-process suite", () => {
    const suite = catalog.suites[SUITE];
    expect(suite?.kind).toBe("receipt");
    expect(suite?.command).toEqual(["bun", "qa/desktop-engine-inprocess/suite.ts"]);
    expect(suite?.subjects).toContain("main");
    expect([...(suite?.cases ?? [])].sort()).toEqual([...JOURNEYS].sort());
    for (const id of JOURNEYS) {
      const journey = catalog.journeys.find((entry) => entry.id === id);
      expect(journey?.status === "automated" || journey?.status === "known-failing").toBe(true);
      expect(journey?.suite).toBe(SUITE);
      expect(journey?.source?.path).toBe(
        "qa/desktop-engine-inprocess/chat-device-status.harness.ts",
      );
    }
  });
});
