import { auth } from "@modelcontextprotocol/client";
import { McpDbOAuthClientProvider, preloadMcpOAuthDiscovery } from "./oauth-provider.ts";

let override: typeof auth | null = null;

export function __setSdkAuthForTests(fn: typeof auth | null): void {
  override = fn;
}

export const sdkAuth: typeof auth = async (provider, options) => {
  if (override) return override(provider, options);
  if (provider instanceof McpDbOAuthClientProvider)
    await preloadMcpOAuthDiscovery(
      provider,
      options.serverUrl,
      options.fetchFn ?? provider.fetch,
      options.resourceMetadataUrl,
    );
  return auth(provider, options);
};
