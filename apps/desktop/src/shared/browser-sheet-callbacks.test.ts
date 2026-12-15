import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  connectorIdFromPage,
  isConnectorSignIn,
  MCP_OAUTH_CALLBACK_PATH,
  OAUTH_CALLBACK_PATH,
} from "./browser-sheet-model.ts";
import { decideNavigation } from "./server-address.ts";

const server = "https://subkit.example.com";
const local = "http://127.0.0.1:47321";

function authorize(
  redirect: string,
  params: Record<string, string | null> = {},
  base = "https://mcp.linear.app/authorize",
): string {
  const url = new URL(base);
  const all: Record<string, string | null> = {
    response_type: "code",
    client_id: "client-1",
    state: "s1",
    code_challenge: "abc",
    code_challenge_method: "S256",
    resource: "https://mcp.linear.app/mcp",
    redirect_uri: redirect,
    ...params,
  };
  for (const [key, value] of Object.entries(all))
    if (value !== null) url.searchParams.set(key, value);
  return url.href;
}

function route(url: string, origin: string): "allow" | "sheet" | "external" | "deny" {
  const decision = decideNavigation(url, origin);
  if (decision === "external" && isConnectorSignIn(url, origin)) return "sheet";
  return decision;
}

describe("callback paths match the engine", () => {
  const engine = join(import.meta.dir, "../../../engine/src");
  const constant = (file: string, name: string) =>
    new RegExp(`export const ${name} = "([^"]+)"`).exec(
      readFileSync(join(engine, file), "utf8"),
    )?.[1];

  test("the MCP callback path is the one the engine registers", () => {
    expect(constant("mcp/client/oauth-redirect.ts", "MCP_OAUTH_CALLBACK_PATH")).toBe(
      MCP_OAUTH_CALLBACK_PATH,
    );
  });

  test("the connector callback path is the one the engine registers", () => {
    expect(constant("credentials/oauth2/redirect-uri.ts", "OAUTH_CALLBACK_PATH")).toBe(
      OAUTH_CALLBACK_PATH,
    );
  });
});

describe("MCP sign-in is recognised", () => {
  const accepted: Array<[string, string, string]> = [
    ["hosted server", server, authorize(`${server}${MCP_OAUTH_CALLBACK_PATH}`)],
    ["local engine on loopback", local, authorize(`${local}${MCP_OAUTH_CALLBACK_PATH}`)],
    [
      "callback with its own query",
      server,
      authorize(`${server}${MCP_OAUTH_CALLBACK_PATH}?connector=c1`),
    ],
    [
      "authorization server on loopback",
      server,
      authorize(`${server}${MCP_OAUTH_CALLBACK_PATH}`, {}, "http://127.0.0.1:9000/authorize"),
    ],
    [
      "without PKCE and resource",
      server,
      authorize(`${server}${MCP_OAUTH_CALLBACK_PATH}`, {
        code_challenge: null,
        code_challenge_method: null,
        resource: null,
      }),
    ],
    [
      "explicit default port",
      server,
      authorize(`https://subkit.example.com:443${MCP_OAUTH_CALLBACK_PATH}`),
    ],
  ];
  test.each(accepted)("%s", (_name, origin, url) => {
    expect(isConnectorSignIn(url, origin)).toBe(true);
    expect(route(url, origin)).toBe("sheet");
  });
});

describe("other links are not taken for a sign-in", () => {
  const mcp = MCP_OAUTH_CALLBACK_PATH;
  const rejected: Array<[string, string]> = [
    ["another server", authorize(`https://evil.example${mcp}`)],
    ["a subdomain of this server", authorize(`https://x.subkit.example.com${mcp}`)],
    ["plain http for an https server", authorize(`http://subkit.example.com${mcp}`)],
    ["another port", authorize(`https://subkit.example.com:8443${mcp}`)],
    ["user info pointing elsewhere", authorize(`https://subkit.example.com@evil.example${mcp}`)],
    ["a trailing slash", authorize(`${server}${mcp}/`)],
    ["a longer path", authorize(`${server}${mcp}/next`)],
    ["a prefixed path", authorize(`${server}/proxy${mcp}`)],
    ["a path with another case", authorize(`${server}/v1/connectors/MCP/oauth/callback`)],
    ["an encoded slash", authorize(`${server}/v1/connectors/mcp%2Foauth/callback`)],
    ["a near miss", authorize(`${server}/v1/connectors/mcp/oauth/callbacks`)],
    ["an implicit grant", authorize(`${server}${mcp}`, { response_type: "token" })],
    ["no response type", authorize(`${server}${mcp}`, { response_type: null })],
    ["no client", authorize(`${server}${mcp}`, { client_id: null })],
    ["an empty client", authorize(`${server}${mcp}`, { client_id: "" })],
    ["no redirect", authorize(`${server}${mcp}`, { redirect_uri: null })],
    ["a redirect that is not a URL", authorize(`${server}${mcp}`, { redirect_uri: "callback" })],
    [
      "a javascript redirect",
      authorize(`${server}${mcp}`, { redirect_uri: `javascript:alert(1)//${mcp}` }),
    ],
    [
      "a non-web authorization page",
      `file:///authorize?response_type=code&client_id=a&redirect_uri=${encodeURIComponent(`${server}${mcp}`)}`,
    ],
    ["not a URL", "not a url"],
    ["an empty string", ""],
  ];
  test.each(rejected)("%s", (_name, url) => {
    expect(isConnectorSignIn(url, server)).toBe(false);
    expect(route(url, server)).not.toBe("sheet");
  });

  test("a loopback engine does not accept localhost for 127.0.0.1", () => {
    expect(isConnectorSignIn(authorize(`http://localhost:47321${mcp}`), local)).toBe(false);
  });

  test("a page on this server stays in the Cockpit window", () => {
    expect(route(`${server}${mcp}?code=1&state=s1`, server)).toBe("allow");
    expect(route(authorize(`${server}${mcp}`, {}, `${server}/authorize`), server)).toBe("allow");
  });

  test("ordinary external links open in the browser", () => {
    expect(route("https://docs.example.com/guide", server)).toBe("external");
    expect(route("mailto:a@b.c", server)).toBe("external");
  });
});

describe("the sheet names the connector of an MCP sign-in", () => {
  test("reads the connector from the page that started the sign-in", () => {
    expect(connectorIdFromPage(`${server}/cockpit/connectors/mcp_linear-1`)).toBe("mcp_linear-1");
    expect(connectorIdFromPage(`${server}/cockpit/i/t1/connectors/c1#auth`)).toBe("c1");
    expect(connectorIdFromPage(`${server}/cockpit/chat`)).toBeNull();
  });
});
