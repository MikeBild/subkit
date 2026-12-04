import { describe, expect, test } from "bun:test";
import { type TranslationKey, translate } from "@/lib/i18n";
import { activityLine, reduceActivity, startActivity, type TurnActivity } from "./activity";
import type { ActivityNames } from "./activity-labels";
import { turnRail } from "./rail";

const T0 = 1_700_000_000_000;
const GITHUB = "c0ffee00-0000-4000-8000-000000000002";
const names: ActivityNames = {
  connectorName: (id) => (id === GITHUB ? "GitHub" : null),
  workflowName: () => null,
};
const de = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate("de", key, params);

type Frame = { type: string; [key: string]: unknown };
const play = (frames: readonly Frame[]): TurnActivity =>
  frames.reduce(
    (state, frame, index) => reduceActivity(state, frame, T0 + index),
    startActivity(T0),
  );
const rail = (state: TurnActivity) => turnRail(de, state, activityLine(state, T0 + 100), names);
const call = (id: string): Frame => ({
  type: "tool_call_start",
  call_id: id,
  tool: "call_connector",
  input_partial: { connector_id: GITHUB, method: "GET", path: "/pulls" },
});

describe("the rail of a chat turn", () => {
  test("before the first event it prepares", () => {
    const view = rail(startActivity(T0));
    expect(view.state).toBe("preparing");
    expect(view.label).toBe("Kontext laden");
    expect(view.steps.map((step) => step.state)).toEqual(["active", "pending"]);
  });

  test("the model thinks after the context", () => {
    const view = rail(play([{ type: "activity", phase: "composing", label: "composing reply" }]));
    expect(view.state).toBe("running");
    expect(view.label).toBe("Modell denkt");
    expect(view.steps.map((step) => step.state)).toEqual(["done", "active", "pending"]);
  });

  test("each tool step is a marker named after its Connector", () => {
    const view = rail(
      play([call("a"), { type: "tool_result", call_id: "a", output: { ok: true } }, call("b")]),
    );
    expect(view.label).toBe("Schritt 2 · GitHub");
    expect(view.steps.map((step) => [step.label, step.state])).toEqual([
      ["Kontext laden", "done"],
      ["GitHub", "done"],
      ["GitHub", "active"],
      ["Schreibt", "pending"],
    ]);
  });

  test("a failed step shows as failed, writing makes the last marker current", () => {
    const view = rail(
      play([
        call("a"),
        { type: "tool_result", call_id: "a", output: { ok: false, error: "boom" } },
        { type: "text_delta", text: "Hi" },
      ]),
    );
    expect(view.label).toBe("Schreibt");
    expect(view.steps.map((step) => step.state)).toEqual(["done", "failed", "active"]);
  });

  test("a retry or a fallback is a wait on a service", () => {
    const view = rail(
      play([
        {
          type: "activity",
          phase: "composing",
          label: "retrying with the fallback model",
          retry: { attempt: 1, of: 1 },
        },
      ]),
    );
    expect(view.state).toBe("service");
    expect(view.label).toBe("Wechselt zu einem anderen Modell");
  });
});
