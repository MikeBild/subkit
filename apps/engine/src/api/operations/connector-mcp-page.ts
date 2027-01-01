import { createHash } from "node:crypto";
import { textHead } from "@shared/clip-graphemes.ts";

export interface InspectedTool {
  readonly name: string;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly input_schema: Record<string, unknown> | null;
  readonly claims?: "read" | "write" | undefined;
  readonly boundary_descriptor: {
    readonly input_schema_digest: string;
    readonly annotations: Record<string, boolean | undefined>;
  };
}

type ShortenedField = "name" | "title" | "description" | "input_schema";

export interface ShownTool extends InspectedTool {
  readonly shortened?: readonly ShortenedField[];
}

export type ToolSelection =
  | {
      readonly kind: "page";
      readonly tools: readonly ShownTool[];
      readonly total: number;
      readonly next_cursor: string | null;
    }
  | {
      readonly kind: "tool";
      readonly tool: ShownTool;
      readonly total: number;
      readonly cut_schema: Record<string, unknown> | null;
    }
  | { readonly kind: "unknown_tool" }
  | { readonly kind: "invalid_cursor" }
  | { readonly kind: "stale_cursor" };

interface FieldLimits {
  readonly description: number;
  readonly input_schema: number;
}

const PAGE_TOOLS = 20;
const PAGE_CHARS = 5_500;
const NAME_CHARS = 200;
const TITLE_CHARS = 120;
const IN_PAGE: FieldLimits = { description: 300, input_schema: 2_000 };
const ALONE: FieldLimits = { description: 1_000, input_schema: 4_500 };

const CURSOR = /^(\d{1,9})\.([a-f0-9]{12})$/;

function jsonLength(value: unknown): number {
  return JSON.stringify(value).length;
}

export function shortenText(text: string, limit: number): string {
  let head = textHead(text, limit);
  while (jsonLength(head) > limit + 2) head = textHead(head, Math.floor(head.length / 2));
  return head;
}

function shown(tool: InspectedTool, limits: FieldLimits): ShownTool {
  const name = shortenText(tool.name, NAME_CHARS);
  const title = tool.title && shortenText(tool.title, TITLE_CHARS);
  const description = tool.description && shortenText(tool.description, limits.description);
  const input_schema =
    jsonLength(tool.input_schema) > limits.input_schema ? null : tool.input_schema;
  const shortened: ShortenedField[] = [
    ...(name !== tool.name ? (["name"] as const) : []),
    ...(title !== tool.title ? (["title"] as const) : []),
    ...(description !== tool.description ? (["description"] as const) : []),
    ...(input_schema !== tool.input_schema ? (["input_schema"] as const) : []),
  ];
  return {
    name,
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    input_schema,
    ...(tool.claims ? { claims: tool.claims } : {}),
    boundary_descriptor: tool.boundary_descriptor,
    ...(shortened.length > 0 ? { shortened } : {}),
  };
}

function listDigest(tools: readonly InspectedTool[]): string {
  const identity = tools.map((tool) => [tool.name, tool.boundary_descriptor]);
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 12);
}

function pageFrom(tools: readonly InspectedTool[], offset: number): ToolSelection {
  const page: ShownTool[] = [];
  let chars = 0;
  for (const tool of tools.slice(offset, offset + PAGE_TOOLS)) {
    const entry = shown(tool, IN_PAGE);
    chars += jsonLength(entry) + 1;
    if (page.length > 0 && chars > PAGE_CHARS) break;
    page.push(entry);
  }
  const next = offset + page.length;
  return {
    kind: "page",
    tools: page,
    total: tools.length,
    next_cursor: next < tools.length ? `${next}.${listDigest(tools)}` : null,
  };
}

export function selectTools(
  tools: readonly InspectedTool[],
  view: { readonly tool_name?: string; readonly cursor?: string },
): ToolSelection {
  if (view.tool_name !== undefined) {
    const found = tools.find((tool) => tool.name === view.tool_name);
    if (!found) return { kind: "unknown_tool" };
    const tool = shown(found, ALONE);
    return {
      kind: "tool",
      tool,
      total: tools.length,
      cut_schema: tool.shortened?.includes("input_schema") ? found.input_schema : null,
    };
  }
  if (view.cursor === undefined) return pageFrom(tools, 0);
  const [, offset, digest] = CURSOR.exec(view.cursor) ?? [];
  if (offset === undefined) return { kind: "invalid_cursor" };
  if (digest !== listDigest(tools)) return { kind: "stale_cursor" };
  return Number(offset) < tools.length
    ? pageFrom(tools, Number(offset))
    : { kind: "invalid_cursor" };
}
