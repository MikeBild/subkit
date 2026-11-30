import type { explicitProbeRequest } from "@shared/i18n/probe-command.ts";
import {
  draftConnectorView,
  executeConnectorHttpRequest,
  probeMcpConnector,
} from "../../connectors/index.ts";
import type { ToolContext, ToolResult } from "./index.ts";
import { checkTenantPermission, resolveConversationPrincipal } from "./permission-gate.ts";

export async function probeExplicitAddress(
  ctx: ToolContext,
  requested: NonNullable<ReturnType<typeof explicitProbeRequest>>,
): Promise<ToolResult> {
  const principal = ctx.principal ?? (await resolveConversationPrincipal(ctx));
  if (!principal || principal.tenant_id !== ctx.tenant_id) {
    return { ok: false, data: { error: "permission_denied", permission: "connector:test" } };
  }
  const decision = await checkTenantPermission({ ...ctx, principal }, "connector:test", {
    type: "conversation",
    id: ctx.conversation_id,
  });
  if (!decision.allow)
    return { ok: false, data: { error: "permission_denied", permission: decision.permission } };
  const url = requested.url;
  const mcp =
    !requested.httpGet &&
    (ctx.getDraft().connector?.driver === "mcp" || /\/mcp\/?$/i.test(url.pathname));
  const connector = {
    ...draftConnectorView(
      {
        name: "Temporary connection test",
        driver: mcp ? "mcp" : "http",
        environment: "dev",
        auth_type: "none",
        base_url: mcp ? url.href : url.origin,
        ...(mcp ? { config: { mcp: { transport: "http" } } } : {}),
      },
      new Date(),
    ),
    tenant_id: ctx.tenant_id,
  };
  const data = {
    tested_url: url.href,
    method: mcp ? "MCP initialize + tools/list" : "GET",
    persistence: "none",
  };
  try {
    if (mcp) {
      const result = await probeMcpConnector({
        db: ctx.db,
        tenant_id: ctx.tenant_id,
        connector,
        credential_override: null,
        requestSource: "mcp",
      });
      return {
        ok: result.ok,
        data: { ...data, detail: result.detail, tool_count: result.manifest?.tools.length },
      };
    }
    const result = await executeConnectorHttpRequest({
      db: ctx.db,
      tenant_id: ctx.tenant_id,
      connector,
      method: "GET",
      path_or_url: url.href,
      timeout_ms: 15_000,
      ...(ctx.abortSignal ? { signal: ctx.abortSignal } : {}),
    });
    return {
      ok: result.status >= 200 && result.status < 400,
      data: { ...data, status_code: result.status },
    };
  } catch (error) {
    return {
      ok: false,
      data: { ...data, error: error instanceof Error ? error.message : String(error) },
    };
  }
}
