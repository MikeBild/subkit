import { expect, test } from "bun:test";
import { SKILL_LOADING_INSTRUCTIONS } from "./prompts.ts";

test("skill loading starts authoring with only core and connector guidance", () => {
  expect(SKILL_LOADING_INSTRUCTIONS).toContain("workflow-authoring + the relevant connector skill");
  expect(SKILL_LOADING_INSTRUCTIONS).toContain("Do not load topic skills merely to explore");
  expect(SKILL_LOADING_INSTRUCTIONS).not.toContain("When in doubt, load more skills");
});
