import { describe, expect, test } from "bun:test";
import type { ToolPart } from "@/components/ai-elements/tool";
import {
  abstained,
  asksRunApproval,
  repeatedAbstentions,
  runApprovalAnchors,
  runRefOf,
} from "./run-approval";
import { toolRole } from "./steps";

const TASK = "5f47b19e-e8ec-42c7-b757-6dd4f1121ac1";
const RUN = "3bb3420d-af6a-4953-b221-924e5805691d";

function tool(
  callId: string,
  name: string,
  input: unknown,
  output: unknown,
  state: ToolPart["state"] = "output-available",
): ToolPart {
  return {
    type: "dynamic-tool",
    toolName: name,
    toolCallId: callId,
    state,
    input,
    output,
  } as ToolPart;
}

const started = tool(
  "c-run",
  "run_task",
  { task_id: TASK },
  { ok: true, data: { task_run_id: RUN, task_id: TASK, state: "running" } },
);
const read = tool("c-read", "get_task_run", { task_run_id: RUN }, { id: RUN, task_id: TASK });
const refused = (callId: string, capability = "tool.task_run_approval") =>
  tool(
    callId,
    "cannot_help",
    { reason: "I cannot do that.", missing_capability: capability },
    { abstained: true, reason: "I cannot do that.", missing_capability: capability },
  );

describe("runRefOf", () => {
  test("reads the run a run_task call started, wrapped or not", () => {
    expect(runRefOf(started)).toEqual({ taskId: TASK, taskRunId: RUN });
    expect(runRefOf(read)).toEqual({ taskId: TASK, taskRunId: RUN });
  });

  test("ignores other tools and unfinished calls", () => {
    expect(runRefOf(tool("x", "list_tasks", {}, { task_id: TASK, id: RUN }))).toBeNull();
    expect(
      runRefOf(tool("y", "run_task", { task_id: TASK }, undefined, "input-available")),
    ).toBeNull();
  });
});

describe("cannot_help", () => {
  test("an accepted abstention is shown as its own sentence, not as a folded step", () => {
    const ctx = {
      pendingToolCallIds: new Set<string>(),
      liveReviews: new Set<string>(),
      origin: "",
    };
    expect(abstained(refused("a"))).toBe(true);
    expect(toolRole(refused("a"), ctx)).toBe("card");
  });

  test("a refused abstention (the tool was available after all) stays a step", () => {
    const wrong = tool(
      "b",
      "cannot_help",
      { reason: "x", missing_capability: "tool.run_task" },
      { ok: false, data: { error_code: "capability_claim_false" } },
    );
    expect(abstained(wrong)).toBe(false);
  });

  test("knows when the missing piece is the go-ahead for a run", () => {
    expect(asksRunApproval(refused("a"))).toBe(true);
    expect(asksRunApproval(refused("b", "vendor_recipe.codex"))).toBe(false);
  });
});

describe("runApprovalAnchors", () => {
  test("a started run carries the card at its run_task call", () => {
    expect([...runApprovalAnchors([started]).entries()]).toEqual([
      ["c-run", { taskId: TASK, taskRunId: RUN }],
    ]);
  });

  test("a later cannot_help about approving it takes the card over, once", () => {
    const anchors = runApprovalAnchors([started, read, refused("c-1"), refused("c-2")]);
    expect([...anchors.keys()]).toEqual(["c-2"]);
    expect(anchors.get("c-2")).toEqual({ taskId: TASK, taskRunId: RUN });
  });

  test("a run read in a conversation that did not start it still gets the card", () => {
    expect([...runApprovalAnchors([read, refused("c-1")]).keys()]).toEqual(["c-1"]);
  });

  test("without a known run, cannot_help gets no card", () => {
    expect(runApprovalAnchors([refused("c-1")]).size).toBe(0);
  });

  test("the run_task call that carries a card shows its result after the steps", () => {
    const ctx = {
      pendingToolCallIds: new Set<string>(),
      liveReviews: new Set<string>(),
      origin: "",
      runApprovals: new Set(["c-run"]),
    };
    expect(toolRole(started, ctx)).toBe("step-with-result");
  });
});

describe("repeatedAbstentions", () => {
  const abstention = tool(
    "c-abstain",
    "cannot_help",
    { reason: "I cannot read the page.", suggest_alternative: "Send a screenshot of the offer." },
    {
      abstained: true,
      reason: "I cannot read the page.",
      suggest_alternative: "Send a screenshot of the offer.",
    },
  );
  const asked = { role: "user", parts: [{ type: "text", text: "Find the offer." }] };
  const steps = { role: "assistant", parts: [abstention] };
  const said = (text: string) => ({ role: "assistant", parts: [{ type: "text", text }] });

  test("marks reason and suggestion that the answer after the step repeats", () => {
    const repeats = repeatedAbstentions([
      asked,
      steps,
      said("I cannot read  the page.\n\nSend a screenshot of the offer."),
    ]);
    expect(repeats.get("c-abstain")).toEqual({ reason: true, suggestion: true });
  });

  test("marks only the part the answer repeats", () => {
    const repeats = repeatedAbstentions([asked, steps, said("I cannot read the page.")]);
    expect(repeats.get("c-abstain")).toEqual({ reason: true, suggestion: false });
  });

  test("reads text in the same message", () => {
    const repeats = repeatedAbstentions([
      asked,
      { role: "assistant", parts: [abstention, "I cannot read the page."] },
    ]);
    expect(repeats.get("c-abstain")).toEqual({ reason: true, suggestion: false });
  });

  test("reads a stored step whose result is a separate part", () => {
    const stored = {
      role: "assistant",
      parts: [
        {
          type: "tool_call",
          call_id: "c-stored",
          tool: "cannot_help",
          input: {
            reason: "I cannot read the page.",
            suggest_alternative: "Send a screenshot of the offer.",
          },
        },
        {
          type: "tool_result",
          call_id: "c-stored",
          tool: "cannot_help",
          outcome: "success",
          output: {
            ok: true,
            data: {
              abstained: true,
              reason: "I cannot read the page.",
              suggest_alternative: "Send a screenshot of the offer.",
            },
          },
        },
      ],
    };
    const repeats = repeatedAbstentions([
      asked,
      stored,
      said("I cannot read the page.\n\nSend a screenshot of the offer."),
    ]);
    expect(repeats.get("c-stored")).toEqual({ reason: true, suggestion: true });
  });

  test("ignores answers after the next request and steps without abstention", () => {
    expect(
      repeatedAbstentions([
        steps,
        asked,
        said("I cannot read the page."),
        { role: "assistant", parts: [started] },
      ]).size,
    ).toBe(0);
    expect(repeatedAbstentions([asked, steps]).size).toBe(0);
    expect(repeatedAbstentions([asked, steps, said("Something else.")]).size).toBe(0);
  });
});
