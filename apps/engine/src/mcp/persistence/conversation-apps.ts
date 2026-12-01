import { and, eq, isNull } from "drizzle-orm";
import { connectors, conversationToolCalls, type Db } from "../../db/index.ts";

function parseMcpToolName(name: string): { slug: string; remote_tool: string } | null {
  if (!name.startsWith("mcp_")) return null;
  const rest = name.slice(4);
  const at = rest.indexOf("__");
  if (at <= 0) return null;
  const slug = rest.slice(0, at);
  const remote_tool = rest.slice(at + 2);
  return slug && remote_tool ? { slug, remote_tool } : null;
}

export async function getMcpAppCall(
  db: Db,
  tenant_id: string,
  conversation_id: string,
  tool_call_id: string,
) {
  const [call] = await db
    .select({
      tool: conversationToolCalls.tool,
      output: conversationToolCalls.output,
      outcome: conversationToolCalls.outcome,
    })
    .from(conversationToolCalls)
    .where(
      and(
        eq(conversationToolCalls.tenant_id, tenant_id),
        eq(conversationToolCalls.conversation_id, conversation_id),
        eq(conversationToolCalls.id, tool_call_id),
      ),
    )
    .limit(1);
  if (call?.outcome !== "ok" || !call.output || typeof call.output !== "object") return null;
  const output = call.output as Record<string, unknown>;
  const connector_id = typeof output.connector_id === "string" ? output.connector_id : null;
  const connector_slug = typeof output.connector_slug === "string" ? output.connector_slug : null;
  const tool = typeof output.remote_tool === "string" ? output.remote_tool : null;
  const parsed = parseMcpToolName(call.tool);
  if (
    !connector_id ||
    !connector_slug ||
    !tool ||
    !parsed ||
    parsed.slug !== connector_slug ||
    parsed.remote_tool !== tool ||
    (output.ok !== true && output.status !== "succeeded")
  )
    return null;
  const [connector] = await db
    .select({ id: connectors.id })
    .from(connectors)
    .where(
      and(
        eq(connectors.tenant_id, tenant_id),
        eq(connectors.id, connector_id),
        eq(connectors.slug, connector_slug),
        eq(connectors.driver, "mcp"),
        isNull(connectors.deleted_at),
      ),
    )
    .limit(1);
  return connector ? { connector_id: connector.id, tool, output } : null;
}
