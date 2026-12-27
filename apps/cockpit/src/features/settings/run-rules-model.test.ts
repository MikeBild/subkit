import { expect, test } from "bun:test";
import { runRuleMatches, visibleTargets } from "./run-rules-model";

test("edge: many targets show the first three and how many more", () => {
  const targets = ["a", "b", "c", "d", "e"];
  expect(visibleTargets(targets, false)).toEqual({ shown: ["a", "b", "c"], more: 2 });
  expect(visibleTargets(targets, true)).toEqual({ shown: targets, more: 0 });
  expect(visibleTargets(["a", "b", "c"], false)).toEqual({ shown: ["a", "b", "c"], more: 0 });
});

test("search keeps Run rows whose workflow name matches", () => {
  expect(runRuleMatches({ workflow_name: "Weekly mail" }, "")).toBe(true);
  expect(runRuleMatches({ workflow_name: "Weekly mail" }, " mail ")).toBe(true);
  expect(runRuleMatches({ workflow_name: "Weekly mail" }, "invoice")).toBe(false);
});
