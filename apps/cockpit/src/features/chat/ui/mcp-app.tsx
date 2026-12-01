import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/api/client";

type McpAppResult = {
  content: unknown;
  structured_content?: unknown;
};

export type McpAppPayload = {
  connector_id: string;
  tool: string;
  resource: { uri: string; mime_type: string; html: string };
  result: McpAppResult;
};

const EXTERNAL_MCP_TOOL = /^mcp_[a-z0-9_-]+__/i;

const APP_CSP = [
  "default-src 'none'",
  "base-uri 'none'",
  "connect-src 'none'",
  "font-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "img-src data:",
  "media-src 'none'",
  "navigate-to 'none'",
  "object-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "worker-src 'none'",
].join("; ");

const NAVIGATION_GUARD = `<script>(function(){
  var deny = function(){ throw new DOMException('MCP App navigation is disabled', 'SecurityError'); };
  try {
    var locationPrototype = Object.getPrototypeOf(window.location);
    Object.defineProperty(locationPrototype, 'assign', { value: deny, configurable: false, writable: false });
    Object.defineProperty(locationPrototype, 'replace', { value: deny, configurable: false, writable: false });
  } catch (_) {}
  window.addEventListener('click', function(event) {
    var node = event.target;
    while (node && node.tagName !== 'A') node = node.parentElement;
    if (node) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  window.addEventListener('submit', function(event) { event.preventDefault(); event.stopImmediatePropagation(); }, true);
})();</script>`;

function isPayload(value: unknown): value is McpAppPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payload = value as Partial<McpAppPayload>;
  return (
    typeof payload.connector_id === "string" &&
    typeof payload.tool === "string" &&
    Boolean(payload.resource) &&
    typeof payload.resource?.uri === "string" &&
    typeof payload.resource?.mime_type === "string" &&
    typeof payload.resource?.html === "string" &&
    Boolean(payload.result) &&
    typeof payload.result === "object"
  );
}

export function isExternalMcpTool(toolName: string): boolean {
  return EXTERNAL_MCP_TOOL.test(toolName);
}

function hasDesktopMcpAppIsolation(): boolean {
  const desktop = (window as unknown as { subkitDesktop?: { capabilities?: unknown } })
    .subkitDesktop;
  return (
    typeof desktop?.capabilities === "object" &&
    desktop.capabilities !== null &&
    (desktop.capabilities as { mcpAppSandbox?: unknown }).mcpAppSandbox === true
  );
}

export async function loadMcpApp(
  conversationId: string,
  callId: string,
  signal?: AbortSignal,
): Promise<McpAppPayload> {
  const response = await apiRequest<unknown>(
    `/v1/conversations/${encodeURIComponent(conversationId)}/mcp-apps/${encodeURIComponent(callId)}`,
    { signal },
  );
  if (!isPayload(response)) throw new Error("Invalid MCP App response");
  return response;
}

export function sandboxDocument(html: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${APP_CSP}">${NAVIGATION_GUARD}${html}`;
}

function McpAppFrame({ app, callId }: { app: McpAppPayload; callId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const iframe = frame.current;
    const target = iframe?.contentWindow;
    if (!iframe || !target) return;
    let disposed = false;
    const bridge = new AppBridge(
      null,
      { name: "SubKit", version: "1.0.0" },
      { sandbox: { csp: { connectDomains: [], resourceDomains: [], frameDomains: [] } } },
      { hostContext: { platform: "web", displayMode: "inline" } },
    );
    bridge.oninitialized = () => {
      if (disposed) return;
      void bridge.sendToolResult({
        content: app.result.content as never,
        ...(app.result.structured_content === undefined
          ? {}
          : { structuredContent: app.result.structured_content }),
      });
    };
    const transport = new PostMessageTransport(target, target);
    void bridge.connect(transport).then(() => {
      if (!disposed) iframe.srcdoc = sandboxDocument(app.resource.html);
    });
    return () => {
      disposed = true;
      void bridge.close();
    };
  }, [app]);

  return (
    <iframe
      ref={frame}
      title={app.tool}
      sandbox="allow-scripts"
      className="min-h-24 w-full rounded-md border bg-background"
      data-testid={`chat-mcp-app-${callId}`}
    />
  );
}

export function ChatMcpApp({
  conversationId,
  callId,
  toolName,
  succeeded,
}: {
  conversationId: string | undefined;
  callId: string;
  toolName: string;
  succeeded: boolean;
}) {
  const [app, setApp] = useState<McpAppPayload | null>(null);
  const isolatedHost = typeof window !== "undefined" && hasDesktopMcpAppIsolation();

  useEffect(() => {
    setApp(null);
    if (!isolatedHost || !conversationId || !succeeded || !isExternalMcpTool(toolName)) return;
    const controller = new AbortController();
    void loadMcpApp(conversationId, callId, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setApp(response);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [callId, conversationId, isolatedHost, succeeded, toolName]);

  return app ? <McpAppFrame app={app} callId={callId} /> : null;
}
