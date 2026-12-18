import { describe, expect, test } from "bun:test";
import { mcpRedirectUriProblem, readResourceChallenge } from "./oauth-challenge.ts";

describe("mcpRedirectUriProblem", () => {
  test.each([
    "https://subkit.example.com/v1/connectors/mcp/oauth/callback",
    "https://203.0.113.7/v1/connectors/mcp/oauth/callback",
    "http://localhost:8080/v1/connectors/mcp/oauth/callback",
    "http://LOCALHOST:8080/cb",
    "http://app.localhost:3000/cb",
    "http://127.0.0.1:4100/cb",
    "http://127.10.20.30/cb",
    "http://[::1]:4100/cb",
    "http://192.168.1.10:8080/cb",
    "http://10.0.0.5/cb",
    "http://172.16.0.4/cb",
    "http://172.31.255.1/cb",
    "http://169.254.10.1/cb",
    "http://[fd12:3456::1]:8080/cb",
    "http://engine:3000/cb",
    "http://subkit.local/cb",
    "http://subkit.internal:8080/cb",
    "http://nas.lan/cb",
    "http://subkit.home.arpa/cb",
  ])("accepts %s", (uri) => {
    expect(mcpRedirectUriProblem(uri)).toBeNull();
  });

  test.each([
    "http://subkit.example.com/cb",
    "http://subkit.example.com:8080/v1/connectors/mcp/oauth/callback",
    "http://203.0.113.7/cb",
    "http://172.32.0.1/cb",
    "http://172.15.0.1/cb",
    "http://[2001:db8::1]/cb",
    "http://localhost.example.com/cb",
    "http://127.0.0.1.example.com/cb",
    "http://subkit.local.example.com/cb",
  ])("refuses plain HTTP to the public host in %s", (uri) => {
    expect(mcpRedirectUriProblem(uri)).toBe("insecure");
  });

  test.each(["not a url", "ftp://subkit.example.com/cb", "javascript:alert(1)", ""])(
    "refuses %p as invalid",
    (uri) => {
      expect(mcpRedirectUriProblem(uri)).toBe("invalid");
    },
  );
});

function respond(status: number, headers: Record<string, string> = {}) {
  const seen: { method?: string | undefined; body?: unknown; accept?: string | null } = {};
  const fetchFn = async (_url: string | URL, init?: RequestInit) => {
    seen.method = init?.method;
    seen.body = JSON.parse(String(init?.body));
    seen.accept = new Headers(init?.headers).get("accept");
    return new Response("{}", { status, headers });
  };
  return { fetchFn, seen };
}

describe("readResourceChallenge", () => {
  test("reads resource_metadata and scope from a 401 challenge", async () => {
    const { fetchFn, seen } = respond(401, {
      "www-authenticate":
        'Bearer realm="mcp", resource_metadata="https://mcp.example.com/custom/prm", scope="files:read files:write"',
    });
    const challenge = await readResourceChallenge("https://mcp.example.com/mcp", fetchFn);
    expect(challenge.resourceMetadataUrl?.toString()).toBe("https://mcp.example.com/custom/prm");
    expect(challenge.scope).toBe("files:read files:write");
    expect(seen.method).toBe("POST");
    expect(seen.body).toMatchObject({ jsonrpc: "2.0", method: "initialize" });
    expect(seen.accept).toContain("text/event-stream");
  });

  test("reads an unquoted resource_metadata value", async () => {
    const { fetchFn } = respond(401, {
      "www-authenticate": "Bearer resource_metadata=https://mcp.example.com/prm",
    });
    const challenge = await readResourceChallenge("https://mcp.example.com/mcp", fetchFn);
    expect(challenge.resourceMetadataUrl?.toString()).toBe("https://mcp.example.com/prm");
  });

  test("returns nothing for a 401 without a Bearer challenge", async () => {
    const { fetchFn } = respond(401, { "www-authenticate": 'Basic realm="mcp"' });
    expect(await readResourceChallenge("https://mcp.example.com/mcp", fetchFn)).toEqual({});
  });

  test("returns nothing for a 401 without a header", async () => {
    const { fetchFn } = respond(401);
    expect(await readResourceChallenge("https://mcp.example.com/mcp", fetchFn)).toEqual({});
  });

  test("ignores a resource_metadata value that is not a web address", async () => {
    const { fetchFn } = respond(401, {
      "www-authenticate": 'Bearer resource_metadata="file:///etc/passwd", scope="a"',
    });
    expect(await readResourceChallenge("https://mcp.example.com/mcp", fetchFn)).toEqual({
      scope: "a",
    });
  });

  test("ignores a malformed resource_metadata value", async () => {
    const { fetchFn } = respond(401, {
      "www-authenticate": 'Bearer resource_metadata="::not a url::"',
    });
    expect(await readResourceChallenge("https://mcp.example.com/mcp", fetchFn)).toEqual({});
  });

  test.each([200, 302, 403, 404, 500])("returns nothing for HTTP %d", async (status) => {
    const { fetchFn } = respond(status, {
      "www-authenticate": 'Bearer resource_metadata="https://mcp.example.com/prm"',
    });
    expect(await readResourceChallenge("https://mcp.example.com/mcp", fetchFn)).toEqual({});
  });

  test("returns nothing when the server cannot be reached", async () => {
    const fetchFn = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await readResourceChallenge("https://mcp.example.com/mcp", fetchFn)).toEqual({});
  });
});
