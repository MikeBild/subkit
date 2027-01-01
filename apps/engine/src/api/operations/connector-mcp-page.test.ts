import { describe, expect, test } from "bun:test";
import { truncateForLlm } from "../../tools/truncate.ts";
import { type InspectedTool, selectTools } from "./connector-mcp-page.ts";

const DESCRIPTOR = { input_schema_digest: "a".repeat(64), annotations: { readOnlyHint: true } };

function tool(name: string, over: Partial<InspectedTool> = {}): InspectedTool {
  return {
    name,
    description: `Does ${name}`,
    input_schema: { type: "object", properties: { q: { type: "string" } } },
    boundary_descriptor: DESCRIPTOR,
    ...over,
  };
}

const many = (count: number, over: Partial<InspectedTool> = {}) =>
  Array.from({ length: count }, (_, index) => tool(`tool_${index}`, over));

function page(tools: InspectedTool[], cursor?: string) {
  const selected = selectTools(tools, cursor === undefined ? {} : { cursor });
  if (selected.kind !== "page") throw new Error(`expected a page, got ${selected.kind}`);
  return selected;
}

function single(tools: InspectedTool[], tool_name: string) {
  const selected = selectTools(tools, { tool_name });
  if (selected.kind !== "tool") throw new Error(`expected a tool, got ${selected.kind}`);
  return selected;
}

function readAll(tools: InspectedTool[]): string[] {
  const names: string[] = [];
  let cursor: string | undefined;
  for (;;) {
    const current = page(tools, cursor);
    names.push(...current.tools.map((entry) => entry.name));
    if (current.next_cursor === null) return names;
    cursor = current.next_cursor;
  }
}

describe("a page of tools", () => {
  test("AC-3: a small server comes back whole, unchanged and without a cursor", () => {
    const tools = many(3, { title: "Search", claims: "read" });
    expect(page(tools)).toEqual({ kind: "page", tools, total: 3, next_cursor: null });
  });

  test("AC-3: following the cursor returns every tool once and in order", () => {
    const tools = many(53);
    expect(page(tools).tools.length).toBeLessThan(53);
    expect(readAll(tools)).toEqual(tools.map((entry) => entry.name));
  });

  test("a server without tools returns an empty list", () => {
    expect(page([])).toEqual({ kind: "page", tools: [], total: 0, next_cursor: null });
  });

  test.each([
    ["plain text", "d"],
    ["text that JSON escapes", "\u0001"],
  ])("large content of %s stays inside what the chat shows uncut", (_label, letter) => {
    const tools = many(12, {
      name: undefined as never,
      title: letter.repeat(5_000),
      description: letter.repeat(20_000),
      input_schema: { type: "object", description: letter.repeat(20_000) },
    }).map((entry, index) => ({ ...entry, name: `tool_${index}` }));
    let cursor: string | undefined;
    for (let seen = 0; seen < tools.length; ) {
      const current = page(tools, cursor);
      expect(truncateForLlm(current.tools, 6_000).truncated).toBe(false);
      for (const entry of current.tools) {
        expect(entry.shortened).toEqual(["title", "description", "input_schema"]);
        expect(entry.input_schema).toBeNull();
        expect(entry.boundary_descriptor).toEqual(DESCRIPTOR);
      }
      seen += current.tools.length;
      cursor = current.next_cursor ?? undefined;
    }
  });

  test("a tool without a description has none and is not marked as shortened", () => {
    const [entry] = page([tool("quiet", { description: "" })]).tools;
    expect(entry).toEqual({
      name: "quiet",
      input_schema: { type: "object", properties: { q: { type: "string" } } },
      boundary_descriptor: DESCRIPTOR,
    });
  });
});

describe("the cursor", () => {
  test.each(["", "nonsense", "-1.abc", "1", "999999"])("refuses %p", (cursor) => {
    expect(selectTools(many(53), { cursor })).toEqual({ kind: "invalid_cursor" });
  });

  test("refuses to continue when the server changed its list in between", () => {
    const tools = many(53);
    const cursor = page(tools).next_cursor as string;
    const added = [tool("new_first"), ...tools];
    const changed = tools.map((entry, index) =>
      index === 40
        ? tool(entry.name, {
            boundary_descriptor: { input_schema_digest: "b".repeat(64), annotations: {} },
          })
        : entry,
    );
    expect(selectTools(added, { cursor })).toEqual({ kind: "stale_cursor" });
    expect(selectTools(changed, { cursor })).toEqual({ kind: "stale_cursor" });
  });
});

describe("one tool by name", () => {
  test("AC-3: returns only that tool, also when it is not on the first page", () => {
    const tools = many(53);
    expect(single(tools, "tool_47")).toEqual({
      kind: "tool",
      tool: tools[47] as InspectedTool,
      total: 53,
      cut_schema: null,
    });
  });

  test("shows a schema a page would cut", () => {
    const input_schema = { type: "object", description: "x".repeat(3_000) };
    const tools = [tool("wide", { input_schema })];
    expect(page(tools).tools[0]?.input_schema).toBeNull();
    expect(single(tools, "wide").tool.input_schema).toEqual(input_schema);
  });

  test("hands out the complete schema separately when even one tool is too large", () => {
    const input_schema = { type: "object", description: "x".repeat(20_000) };
    const selected = single([tool("huge", { input_schema })], "huge");
    expect(selected.tool.input_schema).toBeNull();
    expect(selected.tool.shortened).toEqual(["input_schema"]);
    expect(selected.tool.boundary_descriptor).toEqual(DESCRIPTOR);
    expect(selected.cut_schema).toEqual(input_schema);
  });

  test("says when the server has no tool of that name", () => {
    expect(selectTools(many(2), { tool_name: "TOOL_1" })).toEqual({ kind: "unknown_tool" });
  });
});
