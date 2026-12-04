import type { OAuthDiscoveryState } from "@modelcontextprotocol/client";
import {
  classifyLocalTarget,
  type LocalMcpScope,
  localTargetMatchesScope,
} from "../../connectors/index.ts";

import { logger } from "../../logging/index.ts";

export class LocalOAuthScope {
  private issuer: LocalMcpScope | undefined;

  constructor(private readonly resource: LocalMcpScope | undefined) {}

  restore(state: OAuthDiscoveryState | undefined): void {
    this.observe(state?.resourceMetadata);
  }

  private observe(metadata: unknown): void {
    if (!this.resource || !metadata || typeof metadata !== "object") return;
    const value = metadata as { resource?: unknown; authorization_servers?: unknown };
    if (value.resource !== this.resource.origin || !Array.isArray(value.authorization_servers))
      return;
    const issuer = value.authorization_servers[0];
    if (typeof issuer !== "string" || !URL.canParse(issuer)) return;
    const url = new URL(issuer);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      classifyLocalTarget(url) === null
    )
      return;
    this.issuer = { origin: url.origin };
  }

  forTarget(target: Parameters<typeof fetch>[0]): LocalMcpScope | undefined {
    const url = new URL(target instanceof Request ? target.url : target);
    if (this.resource && localTargetMatchesScope(url, this.resource)) return this.resource;
    return this.issuer && localTargetMatchesScope(url, this.issuer) ? this.issuer : this.resource;
  }

  async observeResponse(target: Parameters<typeof fetch>[0], response: Response): Promise<void> {
    if (!this.resource || !response.ok) return;
    const url = new URL(target instanceof Request ? target.url : target);
    if (
      !localTargetMatchesScope(url, this.resource) ||
      !/^\/\.well-known\/oauth-protected-resource(?:\/|$)/.test(url.pathname) ||
      (response.url && !localTargetMatchesScope(new URL(response.url), this.resource))
    )
      return;
    const metadata: unknown = await response
      .clone()
      .json()
      .catch(() => {
        logger.debug({
          module: "mcp_oauth",
          action: "discovery.invalid_json",
          msg: "Protected resource metadata is not valid JSON",
        });
        return null;
      });
    this.observe(metadata);
  }
}
