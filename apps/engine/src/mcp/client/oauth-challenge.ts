import { extractWWWAuthenticateParams, type FetchLike } from "@modelcontextprotocol/client";
import { logger } from "../../logging/index.ts";

const CHALLENGE_TIMEOUT_MS = 5_000;
const WEB_PROTOCOLS = new Set(["https:", "http:"]);

const INITIALIZE_BODY = JSON.stringify({
  jsonrpc: "2.0",
  id: 0,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "subkit", version: "1" },
  },
});

export interface ResourceChallenge {
  resourceMetadataUrl?: URL;
  scope?: string;
}

export async function readResourceChallenge(
  serverUrl: string | URL,
  fetchFn: FetchLike,
): Promise<ResourceChallenge> {
  try {
    const response = await fetchFn(serverUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: INITIALIZE_BODY,
      redirect: "manual",
      signal: AbortSignal.timeout(CHALLENGE_TIMEOUT_MS),
    });
    await response.body?.cancel().catch((err: unknown) => logChallengeMiss("body_cancel", err));
    if (response.status !== 401) return {};
    const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(response);
    return {
      ...(resourceMetadataUrl && WEB_PROTOCOLS.has(resourceMetadataUrl.protocol)
        ? { resourceMetadataUrl }
        : {}),
      ...(scope ? { scope } : {}),
    };
  } catch (err) {
    logChallengeMiss("request", err);
    return {};
  }
}

function logChallengeMiss(stage: string, err: unknown): void {
  logger.debug({
    module: "mcp_oauth",
    action: "authorize.challenge_unread",
    msg: "the MCP server's authorization challenge could not be read; discovery falls back to well-known metadata",
    stage,
    error_class: err instanceof Error ? err.name : "Error",
  });
}

const LOOPBACK_HOSTS = new Set(["localhost", "[::1]", "::1"]);
const PRIVATE_IPV4 = [
  /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^192\.168\.\d{1,3}\.\d{1,3}$/,
  /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/,
  /^169\.254\.\d{1,3}\.\d{1,3}$/,
];
const PRIVATE_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa"];

export type RedirectUriProblem = "invalid" | "insecure";

export function mcpRedirectUriProblem(redirectUri: string): RedirectUriProblem | null {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return "invalid";
  }
  if (url.protocol === "https:") return null;
  if (url.protocol !== "http:") return "invalid";
  return isPrivateHost(url.hostname) ? null : "insecure";
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) return true;
  if (PRIVATE_IPV4.some((range) => range.test(host))) return true;
  if (host.startsWith("[")) return /^\[(fc|fd|fe8|fe9|fea|feb)/.test(host);
  if (!host.includes(".")) return true;
  return PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix));
}
