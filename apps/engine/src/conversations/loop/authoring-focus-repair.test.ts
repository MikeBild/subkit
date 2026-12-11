import { describe, expect, it } from "bun:test";
import { authoringFocusRepair } from "./authoring-focus-repair.ts";

const call = (toolName: string) => ({
  type: "tool-call" as const,
  toolCallId: "call-1",
  toolName,
  input: JSON.stringify({ patches: [] }),
});

describe("a call to a locked authoring tool opens the authoring focus instead of failing", () => {
  it("rewrites a workflow tool to switch_authoring_focus with focus=workflow", () => {
    const repaired = authoringFocusRepair(call("edit_workflow_patch"), {
      switch_authoring_focus: {},
      list_workflows: {},
    });
    expect(repaired?.toolName).toBe("switch_authoring_focus");
    expect(JSON.parse(String(repaired?.input))).toEqual({ focus: "workflow" });
  });

  it("rewrites a connector tool to focus=connector", () => {
    const repaired = authoringFocusRepair(call("start_connector_from_description"), {
      switch_authoring_focus: {},
    });
    expect(JSON.parse(String(repaired?.input))).toEqual({ focus: "connector" });
  });

  it("leaves unknown tools, present tools and palettes without the switch alone", () => {
    expect(authoringFocusRepair(call("made_up_tool"), { switch_authoring_focus: {} })).toBeNull();
    expect(
      authoringFocusRepair(call("edit_workflow_patch"), {
        switch_authoring_focus: {},
        edit_workflow_patch: {},
      }),
    ).toBeNull();
    expect(authoringFocusRepair(call("edit_workflow_patch"), { list_workflows: {} })).toBeNull();
  });
});
