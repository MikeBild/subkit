import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolPart } from "@/components/ai-elements/tool";
import {
  foldTranscript,
  hiddenHandoffFillers,
  isHandoffFiller,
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
      { id: "a1", role: "assistant", parts: [text("Ich prüfe das."), call("c1", "get_workflow")] },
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
    expect(summarizeSteps(tools)).toEqual({ total: 2, problems: 1, running: 0 });
  });
});

describe("hand-off filler", () => {
  const confirm =
    "Für diesen Schritt brauche ich deine Bestätigung; ausgeführt wurde noch nichts. Nächster Schritt: In der Karte bestätigen oder ablehnen.";

  test("hides the line that restates a card shown in the same turn", () => {
    const hidden = hiddenHandoffFillers(
      [
        { id: "u1", role: "user", text: "Speicher den Entwurf", asksPerson: false },
        { id: "a1", role: "assistant", text: null, asksPerson: true },
        { id: "a2", role: "assistant", text: confirm, asksPerson: false },
      ],
      false,
    );
    expect([...hidden]).toEqual(["a2"]);
  });

  test("keeps it when no card is shown, and keeps real answers", () => {
    expect(
      hiddenHandoffFillers(
        [
          { id: "a1", role: "assistant", text: null, asksPerson: true },
          { id: "u1", role: "user", text: "Weiter", asksPerson: false },
          { id: "a2", role: "assistant", text: confirm, asksPerson: false },
        ],
        false,
      ).size,
    ).toBe(0);
    expect(isHandoffFiller("Der Connector antwortet.")).toBe(false);
    expect(isHandoffFiller(`  ${confirm.replace(" ", "\n")} `)).toBe(true);
  });

  test("matches the engine's hand-off lines word for word (drift guard)", () => {
    const engine = readFileSync(
      join(import.meta.dir, "../../../../../engine/src/conversations/handoff-summary.ts"),
      "utf8",
    );
    const block = engine.slice(
      engine.indexOf("const OTHER_HANDOFFS"),
      engine.indexOf("export function handoffSummary"),
    );
    const lines = [...block.matchAll(/"((?:[^"\\]|\\.)+)"/g)]
      .map((match) => match[1] ?? "")
      .filter((line) => line.includes(" "));
    expect(lines.length).toBe(10);
    for (const line of lines) expect(isHandoffFiller(line)).toBe(true);
  });
});
