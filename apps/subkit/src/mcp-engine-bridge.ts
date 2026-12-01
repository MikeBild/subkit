import { VERSION } from "@cli-core/version.ts";
import { StreamableHTTPClientTransport, type Transport } from "@modelcontextprotocol/client";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import type { ResolvedProfile } from "./config.ts";

export async function runEngineMcpBridge(profile: ResolvedProfile): Promise<void> {
  const local = new StdioServerTransport();
  const upstream = new StreamableHTTPClientTransport(
    new URL("mcp", `${profile.engine_url.replace(/\/$/, "")}/`),
    {
      requestInit: {
        redirect: "error",
        headers: {
          authorization: `Bearer ${profile.api_key}`,
          "user-agent": `subkit-cli/${VERSION} (mcp)`,
          ...(profile.active_tenant_id ? { "x-subkit-tenant": profile.active_tenant_id } : {}),
        },
      },
    },
  );
  await bridgeTransports(local, upstream);
  process.stdin.once("end", () => {
    void local.close();
  });
}

export async function bridgeTransports(local: Transport, upstream: Transport): Promise<void> {
  const report = () => {
    process.stderr.write("subkit mcp: transport unavailable\n");
  };
  local.onerror = report;
  upstream.onerror = report;

  let initializing: string | number | undefined;
  local.onclose = () => {
    void upstream.close().catch(report);
  };
  upstream.onmessage = (message) => {
    if ("id" in message && message.id === initializing) {
      initializing = undefined;
      if ("result" in message && typeof message.result.protocolVersion === "string")
        upstream.setProtocolVersion?.(message.result.protocolVersion);
    }
    void local.send(message).catch(report);
  };
  local.onmessage = (message) => {
    if ("method" in message && message.method === "initialize" && "id" in message)
      initializing = message.id;
    void upstream.send(message).catch(async () => {
      if ("id" in message && message.id === initializing) initializing = undefined;
      if ("method" in message && "id" in message) {
        await local
          .send({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32603, message: "The connection to the SubKit engine failed." },
          })
          .catch(report);
      }
    });
  };
  await upstream.start();
  try {
    await local.start();
  } catch (error) {
    await upstream.close();
    throw error;
  }
}
