import { expect, test } from "bun:test";
import { suitesNotRun } from "../../qa/runner/core/retest.ts";

test("bug #1602: a suite that could not run fails the shard", () => {
  expect(
    suitesNotRun([
      { suite: "api", error: "/verification/trigger answered 404: task_not_found" },
      { suite: "cli" },
    ]),
  ).toEqual(["api: /verification/trigger answered 404: task_not_found"]);
  expect(suitesNotRun([{ suite: "api" }, { suite: "cli" }])).toEqual([]);
});
