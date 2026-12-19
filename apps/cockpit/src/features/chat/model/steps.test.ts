import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HANDOFF_CARD_LINES } from "@shared/i18n/handoff-card-lines.ts";
import type { ToolPart } from "@/components/ai-elements/tool";
import {
  foldTranscript,
  hiddenHandoffFillers,
  isHandoffFiller,
  stepHasProblem,
  stepWasStopped,
  summarizeSteps,
  toolRole,
} from "./steps";
import { groupMessageParts } from "./transcript";

const call = (callId: string, tool: string, input: unknown = {}) => ({
  type: "tool_call",
  call_id: callId,
  tool,
  input,
});
const result = (callId: string, output: unknown, outcome = "ok") => ({
  type: "tool_result",
  call_id: callId,
  output,
  outcome,
});
const text = (value: string) => ({ type: "text", text: value });

const ctx = (pending: string[] = []) => ({
  pendingToolCallIds: new Set(pending),
  liveReviews: new Set<string>(),
  origin: "https://cockpit.test",
});

function messages(list: { id: string; role: string; parts: unknown[] }[], pending: string[] = []) {
  const grouped = list.map((message) => ({
    id: message.id,
    role: message.role,
    groups: groupMessageParts(message.parts),
  }));
  return foldTranscript(grouped, (tool) => toolRole(tool, ctx(pending)));
}

describe("foldTranscript", () => {
  test("folds all steps of a turn into one group, even across assistant messages", () => {
    const folded = messages([
      { id: "u1", role: "user", parts: [text("Teste den Connector")] },
      {
        id: "a1",
        role: "assistant",
        parts: [call("c1", "get_connector"), result("c1", { id: "x" })],
      },
      {
        id: "a2",
        role: "assistant",
        parts: [call("c2", "fetch_connector_docs"), call("c3", "test_connector")],
      },
      { id: "a3", role: "assistant", parts: [text("Der Connector antwortet.")] },
    ]);
    expect(folded[1]).toEqual([]);
    expect(folded[2]).toEqual([]);
    const [steps, answer] = folded[3] ?? [];
    if (steps?.kind !== "steps") throw new Error("expected one step group before the answer");
    expect(steps.tools.map((tool) => tool.toolCallId)).toEqual(["c1", "c2", "c3"]);
    expect(answer?.kind).toBe("group");
  });

  test("a turn that ends on steps keeps them after its last element, before the next turn", () => {
    const folded = messages([
      {
        id: "a1",
        role: "assistant",
        parts: [text("Let me check that."), call("c1", "get_workflow")],
      },
      { id: "u2", role: "user", parts: [text("Danke")] },
    ]);
    expect(folded[0]?.map((item) => item.kind)).toEqual(["group", "steps"]);
    expect(folded[1]?.map((item) => item.kind)).toEqual(["group"]);
  });

  test("a step that needs the person is never folded and splits the steps around it", () => {
    const folded = messages(
      [
        {
          id: "a1",
          role: "assistant",
          parts: [
            call("c1", "get_connector"),
            call("c2", "ask_user_confirm", { question: "Speichern?" }),
            call("c3", "save_workflow_draft"),
          ],
        },
      ],
      ["c2"],
    );
    expect(folded[0]?.map((item) => item.kind)).toEqual(["steps", "group", "steps"]);
  });

  test("an answered question becomes a receipt; nothing is dropped from the record", () => {
    const parts = [
      call("c1", "ask_user_text", { question: "Welche Umgebung?" }),
      result("c1", { answer: "prod" }),
      call("c2", "list_workflows"),
    ];
    const folded = messages([{ id: "a1", role: "assistant", parts }]);
    const items = folded[0] ?? [];
    expect(items.map((item) => item.kind)).toEqual(["group", "steps"]);
    const tools = items.flatMap((item) =>
      item.kind === "steps"
        ? item.tools.map((tool) => tool.toolCallId)
        : item.group.kind === "tool"
          ? [item.group.tool.toolCallId]
          : [],
    );
    expect(tools).toEqual(["c1", "c2"]);
  });

  test("an answered final card stays visible as its decision line, not as “1 Schritt”", () => {
    const decided = (state: string) => ({
      type: "tool_result",
      call_id: "c1",
      output: { confirmed: state === "confirmed" },
      outcome: "ok",
      confirmation_state: state,
    });
    for (const state of ["confirmed", "declined"]) {
      const parts = [
        call("c1", "ask_user_confirm", {
          question: "Save, turn on in production and run once?",
          commit_intent: { kind: "save_workflow_draft" },
        }),
        decided(state),
      ];
      const folded = messages([{ id: "a1", role: "assistant", parts }]);
      expect(folded[0]?.map((item) => item.kind)).toEqual(["group"]);
    }
  });

  test("a sent support report is not turned into a decision line", () => {
    const parts = [
      call("c1", "ask_user_confirm", {
        kind: "support_report",
        question: "Saving fails",
      }),
      { ...result("c1", { confirmed: true }), confirmation_state: "confirmed" },
    ];
    const folded = messages([{ id: "a1", role: "assistant", parts }]);
    expect(folded[0]?.map((item) => item.kind)).toEqual(["steps"]);
  });

  test("a run with a result stays in the fold and also shows its result", () => {
    const folded = messages([
      {
        id: "a1",
        role: "assistant",
        parts: [
          call("c1", "run_workflow"),
          result("c1", {
            output: { url: "https://x.test/r", expires_at: "2999-01-01T00:00:00Z" },
          }),
        ],
      },
    ]);
    expect(folded[0]?.map((item) => item.kind)).toEqual(["steps", "group"]);
  });
});

describe("summarizeSteps", () => {
  test("counts problems so the folded row can warn", () => {
    const tools = groupMessageParts([
      call("c1", "test_connector"),
      result("c1", { ok: false }, "error"),
      call("c2", "get_connector"),
      result("c2", { id: "x" }),
    ]).flatMap((group) =>
      group.kind === "tool" ? [group.tool] : group.kind === "background" ? group.tools : [],
    ) as ToolPart[];
    expect(summarizeSteps(tools)).toEqual({ total: 2, problems: 1, stopped: 0, running: 0 });
  });

  test("a step the person stopped counts as stopped, not as a problem", () => {
    const tools = groupMessageParts([
      call("c1", "switch_authoring_focus"),
      result(
        "c1",
        { ok: false, error: "conversation_cancelled", error_code: "tool_execution_failed" },
        "error",
      ),
      call("c2", "probe_connector"),
      result("c2", { ok: false, error_code: "conversation_cancelled" }, "error"),
      call("c3", "get_connector"),
    ]).flatMap((group) =>
      group.kind === "tool" ? [group.tool] : group.kind === "background" ? group.tools : [],
    ) as ToolPart[];
    expect(summarizeSteps(tools)).toEqual({ total: 3, problems: 0, stopped: 2, running: 1 });
    expect(tools.map(stepWasStopped)).toEqual([true, true, false]);
    expect(tools.map(stepHasProblem)).toEqual([false, false, false]);
  });

  test("a device step stopped by the person is stopped, a device failure stays a problem", () => {
    const tools = groupMessageParts([
      call("d1", "browser_handover"),
      result("d1", { ok: false, error_code: "cancelled", data: { status: "aborted" } }, "error"),
      call("d2", "browser_press"),
      result(
        "d2",
        { ok: false, error_code: "device_stopped", data: { status: "aborted" } },
        "error",
      ),
      call("d3", "browser_open"),
      result("d3", { ok: false, error_code: "cancelled", data: { status: "failed" } }, "error"),
    ]).flatMap((group) =>
      group.kind === "tool" ? [group.tool] : group.kind === "background" ? group.tools : [],
    ) as ToolPart[];
    expect(tools.map(stepWasStopped)).toEqual([true, true, false]);
    expect(tools.map(stepHasProblem)).toEqual([false, false, true]);
  });
});

describe("hand-off filler", () => {
  const confirm = HANDOFF_CARD_LINES.de.confirm;

  test("hides every hand-off line, whether its card is open, answered or gone", () => {
    const hidden = hiddenHandoffFillers([
      { id: "u1", role: "user", text: "Speicher den Entwurf" },
      { id: "a1", role: "assistant", text: null },
      { id: "a2", role: "assistant", text: confirm },
      { id: "u2", role: "user", text: "Weiter" },
      { id: "a3", role: "assistant", text: HANDOFF_CARD_LINES.en.confirm },
      { id: "a4", role: "assistant", text: "Der Connector antwortet." },
    ]);
    expect([...hidden]).toEqual(["a2", "a3"]);
    expect(isHandoffFiller("Der Connector antwortet.")).toBe(false);
    expect(isHandoffFiller(`  ${confirm.replace(" ", "\n")} `)).toBe(true);
  });

  test("a hidden hand-off line or an empty text does not split the steps around it", () => {
    const folded = messages([
      { id: "u1", role: "user", parts: [text("Check the workflow")] },
      { id: "a1", role: "assistant", parts: [call("c1", "get_workflow"), text(confirm)] },
      { id: "a2", role: "assistant", parts: [call("c2", "get_connector"), text("  ")] },
      {
        id: "a3",
        role: "assistant",
        parts: [call("c3", "list_executions"), text(HANDOFF_CARD_LINES.en.choice)],
      },
      { id: "a4", role: "assistant", parts: [text("Alles in Ordnung.")] },
    ]);
    expect(folded[1]).toEqual([]);
    expect(folded[2]).toEqual([]);
    expect(folded[3]).toEqual([]);
    const [steps, answer] = folded[4] ?? [];
    if (steps?.kind !== "steps") throw new Error("expected one step group before the answer");
    expect(steps.tools.map((tool) => tool.toolCallId)).toEqual(["c1", "c2", "c3"]);
    expect(answer?.kind).toBe("group");
  });

  test("matches the engine's hand-off lines word for word (drift guard)", () => {
    const engine = readFileSync(
      join(import.meta.dir, "../../../../../engine/src/conversations/handoff-summary.ts"),
      "utf8",
    );
    expect(engine).toContain("HANDOFF_CARD_LINES[p.locale][p.handoff]");
    const lines = Object.values(HANDOFF_CARD_LINES).flatMap((byKind) => Object.values(byKind));
    expect(lines.length).toBe(10);
    for (const line of lines) expect(isHandoffFiller(line)).toBe(true);
  });
});
