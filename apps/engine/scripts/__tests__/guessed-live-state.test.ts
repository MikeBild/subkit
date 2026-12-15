import { describe, expect, test } from "bun:test";
import {
  findGuessedLiveState,
  GUESSED_LIVE_STATE_EXEMPT,
  GUESSED_LIVE_STATE_SCOPE,
} from "../audit/guessed-live-state.ts";

describe("findGuessedLiveState", () => {
  test("flags an on state read from lifecycle alone", () => {
    expect(
      findGuessedLiveState(
        "badge.ts",
        [
          "export function badge(workflow) {",
          '  return workflow.lifecycle === "active" ? "status.enabled" : "status.saved";',
          "}",
        ].join("\n"),
      ),
    ).toEqual([{ line: 2, text: 'workflow.lifecycle === "active"' }]);
  });

  test("flags a schedule or hook state used as the on flag", () => {
    expect(
      findGuessedLiveState(
        "tile.tsx",
        [
          "export function Tile({ schedule, hooks }) {",
          '  const on = schedule.state === "active";',
          '  const hookOn = hooks.some((hook) => "active" !== hook.state);',
          "  return on && hookOn;",
          "}",
        ].join("\n"),
      ).map((hit) => hit.line),
    ).toEqual([2, 3]);
  });

  test("accepts a comparison inside a function that also reads the approval", () => {
    expect(
      findGuessedLiveState(
        "tile.tsx",
        [
          "export function tile(invocation, schedule) {",
          "  const approved = liveRunAllowed(invocation);",
          '  const of = (enabled) => (enabled && approved ? "on" : "waiting");',
          '  return of(schedule.state === "active");',
          "}",
          "export function badge(workflow) {",
          '  if (workflow.operating_status === "repair_required") return "repair";',
          '  return workflow.lifecycle !== "active" ? "saved" : "enabled";',
          "}",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test("ignores step, row and rule states and archived lifecycles", () => {
    expect(
      findGuessedLiveState(
        "steps.ts",
        [
          'const running = steps.findIndex((step) => step.state === "active");',
          'const live = rule.state === "active";',
          'const archived = record.lifecycle === "archived";',
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  test("covers workflow and chat model and ui files, not tests or stories", () => {
    expect(
      GUESSED_LIVE_STATE_SCOPE.test("apps/cockpit/src/features/chat/model/saved-badge.ts"),
    ).toBe(true);
    expect(
      GUESSED_LIVE_STATE_SCOPE.test(
        "apps/cockpit/src/features/workflows/ui/workflow-invocation.tsx",
      ),
    ).toBe(true);
    expect(GUESSED_LIVE_STATE_SCOPE.test("apps/cockpit/src/features/rules/model/rules.ts")).toBe(
      false,
    );
    expect(GUESSED_LIVE_STATE_EXEMPT.test("features/chat/model/saved-badge.test.ts")).toBe(true);
    expect(GUESSED_LIVE_STATE_EXEMPT.test("features/workflows/ui/tile.stories.tsx")).toBe(true);
  });
});
