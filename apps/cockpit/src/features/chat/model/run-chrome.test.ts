import { expect, test } from "bun:test";
import { conversationChrome } from "./run-chrome";

test("a run conversation shows its state once, in the run strip", () => {
  expect(conversationChrome({ runStrip: true, contextOpen: false })).toEqual({
    headerBadge: false,
    headerSummary: false,
    playbookLine: false,
  });
});

test("an ordinary conversation keeps its badge, setup line and playbook line", () => {
  expect(conversationChrome({ runStrip: false, contextOpen: false })).toEqual({
    headerBadge: true,
    headerSummary: true,
    playbookLine: true,
  });
});

test("an open context panel already shows the playbook", () => {
  expect(conversationChrome({ runStrip: false, contextOpen: true }).playbookLine).toBe(false);
});
