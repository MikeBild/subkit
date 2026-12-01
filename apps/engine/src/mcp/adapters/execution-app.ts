import { getUiCapability, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";

export const executionApp = {
  uri: "ui://subkit/execution-result",
  name: "Workflow execution result",
  mimeType: RESOURCE_MIME_TYPE,
} as const;

export async function readExecutionApp() {
  const { cachedCockpitAsset } = await import("../../http/index.ts");
  const file = cachedCockpitAsset("mcp-execution-result.html");
  if (!file) return null;
  return {
    uri: executionApp.uri,
    mimeType: executionApp.mimeType,
    text: new TextDecoder().decode(file.body),
    _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
  };
}

export async function executionAppAvailable() {
  const { cachedCockpitAsset } = await import("../../http/index.ts");
  return cachedCockpitAsset("mcp-execution-result.html") !== null;
}

export function supportsExecutionApp(capabilities: Parameters<typeof getUiCapability>[0]) {
  return getUiCapability(capabilities)?.mimeTypes?.includes(RESOURCE_MIME_TYPE) === true;
}
