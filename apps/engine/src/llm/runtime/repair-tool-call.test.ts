import { describe, expect, test } from "bun:test";
import type { LanguageModel } from "ai";
import { repairToolCall } from "./repair-tool-call.ts";

const UNUSED_MODEL = {} as unknown as LanguageModel;

function noSuchToolError(toolName: string) {
  const err = new Error(`No such tool: ${toolName}`);
  err.name = "AI_NoSuchToolError";
  // biome-ignore lint/suspicious/noExplicitAny: minimal NoSuchToolError stand-in.
  return err as any;
}

const STUB_TOOL = { description: "stub" } as const;

describe("repairToolCall — missing-tool draft-run rewrite", () => {
  test("wf_<slug> with dry_run_workflow but NOT run_workflow → dry_run_workflow carrying original args as .input", async () => {
    let repairFired = false;
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_1",
        toolName: "wf_render_upload_slides",
        input: JSON.stringify({ deck: "q3", pages: 12 }),
      },
      tools: { dry_run_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      error: noSuchToolError("wf_render_upload_slides"),
      model: UNUSED_MODEL,
      onRepair: () => {
        repairFired = true;
      },
    });

    expect(result).not.toBeNull();
    expect(result?.toolName).toBe("dry_run_workflow");
    const parsed = JSON.parse(result!.input as string);
    expect(parsed).toEqual({ input: { deck: "q3", pages: 12 } });
    expect(repairFired).toBe(true);
  });

  test("bare run_workflow unknown + dry_run_workflow present → same dry_run_workflow rewrite", async () => {
    let repairFired = false;
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_2",
        toolName: "run_workflow",
        input: JSON.stringify({ workflow: "draft", input: { foo: 1 } }),
      },
      tools: { dry_run_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
      onRepair: () => {
        repairFired = true;
      },
    });

    expect(result).not.toBeNull();
    expect(result?.toolName).toBe("dry_run_workflow");
    const parsed = JSON.parse(result!.input as string);
    expect(parsed).toEqual({ input: { workflow: "draft", input: { foo: 1 } } });
    expect(repairFired).toBe(true);
  });

  test("run_workflow naming another saved workflow is never rewritten into a draft run", async () => {
    const call = (input: Record<string, unknown>) => ({
      type: "tool-call" as const,
      toolCallId: "call_other",
      toolName: "run_workflow",
      input: JSON.stringify(input),
    });
    const asked: string[] = [];
    const isOtherWorkflow = async (reference: string) => {
      asked.push(reference);
      return reference === "notiz-save";
    };
    const toFind = await repairToolCall({
      toolCall: call({ workflow: "notiz-save", input: {} }),
      tools: { dry_run_workflow: STUB_TOOL, find_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      isOtherWorkflow,
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
    });
    expect(toFind?.toolName).toBe("find_workflow");
    expect(JSON.parse(toFind!.input as string).query).toBe("notiz save");

    const refused = await repairToolCall({
      toolCall: call({ workflow: "notiz-save" }),
      tools: { dry_run_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      isOtherWorkflow,
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
    });
    expect(refused).toBeNull();

    const ownDraft = await repairToolCall({
      toolCall: call({ workflow: "Notiz zwei" }),
      tools: { dry_run_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      isOtherWorkflow,
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
    });
    expect(ownDraft?.toolName).toBe("dry_run_workflow");

    const unnamed = await repairToolCall({
      toolCall: call({ input: {} }),
      tools: { dry_run_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      isOtherWorkflow,
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
    });
    expect(unnamed?.toolName).toBe("dry_run_workflow");
    expect(asked).toEqual(["notiz-save", "notiz-save", "Notiz zwei"]);
  });

  test("wf_<slug> with run_workflow present → existing run_workflow rewrite (precedence)", async () => {
    let repairFired = false;
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_3",
        toolName: "wf_acme_report",
        input: JSON.stringify({ month: "june" }),
      },
      tools: { run_workflow: STUB_TOOL, dry_run_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      error: noSuchToolError("wf_acme_report"),
      model: UNUSED_MODEL,
      onRepair: () => {
        repairFired = true;
      },
    });

    expect(result?.toolName).toBe("run_workflow");
    const parsed = JSON.parse(result!.input as string);
    expect(parsed.workflow).toBe("acme-report");
    expect(repairFired).toBe(true);
  });

  test("neither run_workflow nor dry_run_workflow nor find_workflow present → null (unknown_tool, existing behavior)", async () => {
    let repairFired = false;
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_4",
        toolName: "wf_render_upload_slides",
        input: JSON.stringify({ deck: "q3" }),
      },
      tools: {} as never,
      messages: [],
      system: "",
      error: noSuchToolError("wf_render_upload_slides"),
      model: UNUSED_MODEL,
      onRepair: () => {
        repairFired = true;
      },
    });

    expect(result).toBeNull();
    expect(repairFired).toBe(false);
  });

  test("wf_<slug> with only find_workflow present → find_workflow query from the slug (chat discover-then-run)", async () => {
    let repairFired = false;
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_5",
        toolName: "wf_berlin_weather_tomorrow",
        input: JSON.stringify({}),
      },
      tools: { find_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      error: noSuchToolError("wf_berlin_weather_tomorrow"),
      model: UNUSED_MODEL,
      onRepair: () => {
        repairFired = true;
      },
    });

    expect(result?.toolName).toBe("find_workflow");
    expect(JSON.parse(result!.input as string).query).toBe("berlin weather tomorrow");
    expect(repairFired).toBe(true);
  });

  test("bare run_workflow with a workflow slug + only find_workflow → find_workflow query from that slug", async () => {
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_6",
        toolName: "run_workflow",
        input: JSON.stringify({ workflow: "berlin-weather-by-date" }),
      },
      tools: { find_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
    });

    expect(result?.toolName).toBe("find_workflow");
    expect(JSON.parse(result!.input as string).query).toBe("berlin weather by date");
  });

  test("bare run_workflow with NO slug + only find_workflow → null (nothing to search on)", async () => {
    const result = await repairToolCall({
      toolCall: {
        type: "tool-call",
        toolCallId: "call_7",
        toolName: "run_workflow",
        input: JSON.stringify({}),
      },
      tools: { find_workflow: STUB_TOOL } as never,
      messages: [],
      system: "",
      error: noSuchToolError("run_workflow"),
      model: UNUSED_MODEL,
    });

    expect(result).toBeNull();
  });
});
