import { describe, expect, test } from "bun:test";
import { generateText, type ToolSet, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { createToolSelection } from "../../llm/index.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import {
  CONNECTOR_AUTHORING_SKILL,
  filterByAuthoringPalette,
  NAMED_PALETTE_TOOLS,
  WORKFLOW_AUTHORING_SKILL,
} from "../tools/authoring-palette.ts";
import { listTools } from "../tools/index.ts";

const sample = tool({
  description: "Example action",
  inputSchema: z.object({}),
  execute: async () => "ok",
});

function palette(size: number): ToolSet {
  return Object.fromEntries(
    Array.from({ length: size }, (_, i) => [`mcp_tenant_action_${i}`, sample]),
  );
}

describe("conversation provider tool selection", () => {
  test("keeps all 128 tools at the boundary without a discovery call", () => {
    const tools = palette(128);
    expect(createToolSelection()(tools, undefined, null, false)).toBeUndefined();
    expect(Object.keys(tools)).toHaveLength(128);
  });

  test("a provider receives at most 128 functions, including the forced original tool", async () => {
    const tools = palette(275);
    tools.ask_user_form = sample;
    const select = createToolSelection();
    let offered: string[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (input) => {
        offered = (input.tools ?? []).map((t) => t.name);
        return {
          content: [{ type: "text", text: "ready" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
    await generateText({
      model,
      tools,
      prompt: "test",
      prepareStep: () => ({
        activeTools: select(tools, undefined, "mcp_tenant_action_274", false) ?? Object.keys(tools),
      }),
    });
    expect(offered).toHaveLength(128);
    expect(offered).toContain("search_available_tools");
    expect(offered).toContain("ask_user_form");
    expect(offered).toContain("mcp_tenant_action_274");
  });

  test("every eligible tool can be browsed and loaded while stage restrictions remain effective", async () => {
    const tools = palette(275);
    const routed = Object.keys(tools).slice(0, 270);
    const select = createToolSelection();
    select(tools, routed, null, false);
    const search = tools.search_available_tools?.execute;
    if (!search) throw new Error("Missing search");
    const seen = new Set();
    for (let offset = 0; offset < routed.length; offset += 12) {
      const result = (await search(
        { query: "", offset },
        { toolCallId: "test", messages: [], context: {} },
      )) as { tools: string[] };
      const active = select(tools, routed, null, false) ?? [];
      expect(active.length).toBeLessThanOrEqual(128);
      for (const name of result.tools) {
        expect(active).toContain(name);
        seen.add(name);
      }
    }
    expect([...seen]).toEqual(routed);
    expect(select(tools, ["mcp_tenant_action_42"], null, false)).toEqual(["mcp_tenant_action_42"]);
    expect(select(tools, routed, null, true)).toEqual([]);
  });

  test("bug #1826: a palette over the limit gives up plain reads, never a tool the palette names", () => {
    for (const skills of [[], [CONNECTOR_AUTHORING_SKILL, WORKFLOW_AUTHORING_SKILL]]) {
      const visible = filterByAuthoringPalette(
        listTools(),
        createEmptyDraftDocument(),
        new Set(skills),
      ).map((entry) => entry.name);
      const padding = Object.keys(palette(128)).map((name) => name.replace("mcp_", "read_"));
      const tools = Object.fromEntries([...padding, ...visible].map((name) => [name, sample]));
      const offered =
        createToolSelection()(tools, undefined, null, false, [], NAMED_PALETTE_TOOLS) ?? [];
      expect(offered).toHaveLength(128);
      expect(offered).toContain("save_task");
      expect(offered).toContain("get_engine_status");
      const named = visible.filter((name) => NAMED_PALETTE_TOOLS.has(name));
      expect(named.filter((name) => !offered.includes(name))).toEqual([]);
    }
  });

  test("bug #1856: the limit never hides the person's tasks, schedules, notes or the diagnosis", () => {
    for (const skills of [[], [CONNECTOR_AUTHORING_SKILL, WORKFLOW_AUTHORING_SKILL]]) {
      const visible = filterByAuthoringPalette(
        listTools(),
        createEmptyDraftDocument(),
        new Set(skills),
      ).map((entry) => entry.name);
      const tools = Object.fromEntries(visible.map((name) => [name, sample]));
      const offered =
        createToolSelection()(tools, undefined, null, false, [], NAMED_PALETTE_TOOLS) ?? [];
      expect(visible.length).toBeGreaterThan(128);
      expect(offered).toEqual(
        expect.arrayContaining([
          "ai_connection_status",
          "diagnose_workflow",
          "find_my_notes",
          "find_task",
          "get_task",
          "get_task_run",
          "list_schedules",
          "list_tasks",
          "propose_workflow_repair",
          "read_my_note",
        ]),
      );
    }
  });
});
