import { type ToolSet, tool } from "ai";
import { z } from "zod";
import { ALWAYS_AVAILABLE } from "./step-router.ts";

const PROVIDER_TOOL_LIMIT = 128;
const SEARCH_PAGE_SIZE = 12;
const SEARCH_TOOL = "search_available_tools";

export function createToolSelection() {
  let eligible: string[] = [];
  let requested: string[] = [];
  let catalog: ToolSet = {};
  const search = tool({
    description:
      "Find and load more tools for the next step. Search by capability or exact tool name. Use an empty query and offset to browse all eligible tools. Call the returned tools by their original names on the next step.",
    inputSchema: z.object({
      query: z.string().max(200),
      offset: z.number().int().nonnegative().optional(),
    }),
    execute: async ({ query, offset = 0 }) => {
      const words = query
        .toLowerCase()
        .trim()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      const matches = eligible.filter((name) =>
        words.every((word) =>
          `${name} ${catalog[name]?.description ?? ""}`.toLowerCase().includes(word),
        ),
      );
      const page = matches.slice(offset, offset + SEARCH_PAGE_SIZE);
      requested = [...new Set([...page, ...requested])].slice(0, PROVIDER_TOOL_LIMIT - 2);
      return {
        tools: page,
        total: matches.length,
        next_offset: offset + page.length < matches.length ? offset + page.length : null,
      };
    },
  });

  return function select(
    tools: ToolSet,
    routed: string[] | undefined,
    forced: string | null,
    forceNoTools: boolean,
    unlocked: readonly string[] = [],
    named: ReadonlySet<string> = new Set(),
  ): string[] | undefined {
    catalog = tools;
    eligible = (routed ?? Object.keys(tools)).filter(
      (name) => name !== SEARCH_TOOL && Object.hasOwn(tools, name),
    );
    if (forceNoTools) {
      eligible = [];
      return [];
    }
    if (forced && Object.hasOwn(tools, forced) && !eligible.includes(forced))
      eligible.unshift(forced);
    if (eligible.length <= PROVIDER_TOOL_LIMIT) {
      return routed === undefined && !Object.hasOwn(tools, SEARCH_TOOL) ? undefined : eligible;
    }
    tools[SEARCH_TOOL] = search;
    const allowed = new Set(eligible);
    const priority = [forced, ...ALWAYS_AVAILABLE, ...requested, ...unlocked].filter(
      (name): name is string => name !== null && allowed.has(name),
    );
    const connected =
      routed === undefined ? eligible.filter((name) => name.startsWith("mcp_")) : [];
    const kept = eligible.filter((name) => named.has(name));
    return [...new Set([SEARCH_TOOL, ...priority, ...connected, ...kept, ...eligible])].slice(
      0,
      PROVIDER_TOOL_LIMIT,
    );
  };
}
