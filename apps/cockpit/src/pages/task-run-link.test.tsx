import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { taskRunTarget } from "./task-run-link";

test("the link of a run opens its chat, or its task when it has no chat", () => {
  expect(taskRunTarget({ conversation_id: "c1", task_id: "t1" })).toContain("/chat/c1");
  expect(taskRunTarget({ conversation_id: null, task_id: "t1" })).toBe("/tasks/t1");
});

test("the Cockpit knows the address SubKit Desktop opens", () => {
  const router = readFileSync(new URL("../app/router.tsx", import.meta.url), "utf8");
  expect(router).toContain('path: "/task-runs/$runId"');
});
