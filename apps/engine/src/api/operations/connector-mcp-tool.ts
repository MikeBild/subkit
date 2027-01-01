import { z } from "@hono/zod-openapi";
import { wrapUntrusted } from "@shared/untrusted-content.ts";
import { rememberRaw } from "../../tools/public/raw-results.ts";
import { type InspectedTool, selectTools, shortenText } from "./connector-mcp-page.ts";
import { isRejection, type Rejection, type ToolBinding } from "./index.ts";

export const InspectMcpConnectorToolInput = z
  .object({
    connector_id: z
      .string()
      .uuid()
      .describe('Id of a saved connector with driver "mcp", as list_connectors returns it.'),
    tool_name: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Exact name of one remote tool: returns only that tool, with more of a long description or schema. Takes precedence over cursor.",
      ),
    cursor: z
      .string()
      .min(1)
      .optional()
      .describe("`next_cursor` of the previous answer, unchanged, to read the next page."),
  })
  .openapi("InspectMcpConnectorToolInput");

type ToolResult = Awaited<ReturnType<ToolBinding<unknown, unknown>["toResult"]>>;

type Surface = "chat" | "mcp";

export type InspectToolArgs = z.infer<typeof InspectMcpConnectorToolInput>;

export interface NotListed {
  readonly malformed: readonly string[];
  readonly unread_pages: boolean;
}

interface InspectedServer {
  readonly connector_id: string;
  readonly slug: string;
  readonly tools: readonly InspectedTool[];
  readonly capabilities: Record<string, boolean> | null;
  readonly instructions: string | null;
  readonly not_listed: NotListed;
}

const INSTRUCTIONS_CHARS = 800;

function marked<T extends Record<string, unknown> | string>(surface: Surface, value: T) {
  return surface === "mcp" ? wrapUntrusted("mcp", value as unknown) : value;
}

function refusal(
  error_code: string,
  message: string,
  next_best_actions: string[],
  details?: Record<string, unknown>,
): ToolResult {
  return {
    ok: false,
    error_code,
    message,
    next_best_actions,
    ...(details ? { details } : {}),
  };
}

function refusedInspection(outcome: Rejection, connector_id: string, surface: Surface): ToolResult {
  switch (outcome.code) {
    case "not_found":
      return refusal(
        outcome.code,
        'This workspace has no MCP connector with this id; a connector of another driver has no MCP tools. Next: call list_connectors with driver "mcp" and pass the id of one of its items.',
        ["list_connectors"],
      );
    case "unprocessable_entity":
      return refusal(
        outcome.code,
        `This MCP connector is disabled, so SubKit does not contact its server. Next: ask a person to enable it on its page in the Cockpit or with \`subkit connectors enable ${connector_id}\`, then call inspect_mcp_connector again.`,
        [],
      );
    case "mcp_handshake_failed":
      return refusal(
        outcome.code,
        "The MCP server did not complete the handshake; `server_answer` holds the reason. Next: call test_connector for the state of the connection. If the server wants a sign-in, a person signs in on the connector's page in the Cockpit; otherwise check that the server runs and that the address is right. Then call inspect_mcp_connector again.",
        ["test_connector", "get_connector"],
        { server_answer: marked(surface, outcome.message) },
      );
    default:
      return refusal(outcome.code, outcome.message, []);
  }
}

function unknownTool(tool_name: string | undefined, not_listed: NotListed): ToolResult {
  const message = not_listed.malformed.some((name) => name === tool_name)
    ? "The server lists a tool with this name, but its entry is not in the MCP format, so SubKit cannot use it. Next: ask the operator of the server to correct the entry, or call inspect_mcp_connector without tool_name and choose another tool."
    : not_listed.unread_pages
      ? "No tool with exactly this name is in the part of the server's tool list that SubKit reads; the setting `connectors.mcp.tools_list_max_pages` limits that part. Next: call inspect_mcp_connector without tool_name and copy a name from the list, or ask a person to raise the setting."
      : "The server offers no tool with exactly this name. Next: call inspect_mcp_connector without tool_name and copy a name from the list.";
  return refusal("mcp_tool_not_found", message, ["inspect_mcp_connector"]);
}

function notListedSteps({ malformed, unread_pages }: NotListed): string[] {
  const entries = malformed.length === 1 ? "1 entry" : `${malformed.length} entries`;
  return [
    ...(malformed.length > 0
      ? [`Left out: ${entries} of the server not in the MCP format, so SubKit cannot use them.`]
      : []),
    ...(unread_pages
      ? [
          "The server has more tools than SubKit reads; the setting `connectors.mcp.tools_list_max_pages` limits the list, and `total` counts only the tools read.",
        ]
      : []),
  ];
}

function instructionsOf(text: string | null) {
  if (!text) return {};
  const instructions = shortenText(text, INSTRUCTIONS_CHARS);
  return {
    instructions,
    ...(instructions === text ? {} : { instructions_shortened: true }),
  };
}

export function inspectionToolResult(
  outcome: InspectedServer | Rejection,
  connector_id: string,
  view: { readonly tool_name?: string; readonly cursor?: string },
  surface: Surface,
): ToolResult {
  if (isRejection(outcome)) return refusedInspection(outcome, connector_id, surface);
  const selected = selectTools(outcome.tools, view);
  const head = { connector_id: outcome.connector_id, slug: outcome.slug };
  switch (selected.kind) {
    case "unknown_tool":
      return unknownTool(view.tool_name, outcome.not_listed);
    case "invalid_cursor":
      return refusal(
        "invalid_cursor",
        "This cursor did not come from inspect_mcp_connector. Next: call it without cursor to read the first page, then pass next_cursor unchanged.",
        ["inspect_mcp_connector"],
      );
    case "stale_cursor":
      return refusal(
        "stale_cursor",
        "The server changed its tools since the page this cursor came from. Next: call inspect_mcp_connector without cursor and read the list again.",
        ["inspect_mcp_connector"],
      );
    case "tool": {
      const ref = selected.cut_schema ? rememberRaw(marked(surface, selected.cut_schema)) : null;
      return {
        ok: true,
        data: marked(surface, {
          ...head,
          tools: [selected.tool],
          total: selected.total,
          next_cursor: null,
          ...(ref
            ? {
                input_schema_ref: ref,
                next_step: `The input schema is too large to show here. Read it with get_raw_result({ ref: "${ref}" }).`,
              }
            : {}),
        }),
      };
    }
    case "page": {
      const cut = selected.tools.some((tool) => tool.shortened !== undefined);
      const not_listed = notListedSteps(outcome.not_listed);
      const steps = [
        ...(selected.total === 0 && not_listed.length === 0 ? ["The server offers no tools."] : []),
        ...not_listed,
        ...(selected.next_cursor
          ? [`More tools follow: call again with cursor: "${selected.next_cursor}".`]
          : []),
        ...(cut
          ? ["`shortened` lists the cut fields of a tool: call with its tool_name to see more."]
          : []),
      ];
      return {
        ok: true,
        data: marked(surface, {
          ...head,
          tools: selected.tools,
          total: selected.total,
          next_cursor: selected.next_cursor,
          ...(steps.length > 0 ? { next_step: steps.join(" ") } : {}),
          ...(view.cursor === undefined
            ? { capabilities: outcome.capabilities, ...instructionsOf(outcome.instructions) }
            : {}),
        }),
      };
    }
  }
}
