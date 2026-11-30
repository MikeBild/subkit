import { describe, expect, test } from "bun:test";
import { generateText, type ToolSet, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { createToolSelection } from "./tool-selection.ts";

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
});
