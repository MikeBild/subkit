import { expect, test } from "bun:test";
import { LocalOAuthScope } from "./local-oauth-scope.ts";

const resource = { origin: "http://localhost:47810/mcp/oauth", tls: { skip_verify: true } };
const issuer = "http://localhost:47811";
const discoveryUrl = "http://localhost:47810/.well-known/oauth-protected-resource/mcp/oauth";

for (const [name, url, body, status] of [
  [
    "ordinary response",
    resource.origin,
    { resource: resource.origin, authorization_servers: [issuer] },
    200,
  ],
  [
    "another resource",
    discoveryUrl,
    { resource: "http://localhost:47810/other", authorization_servers: [issuer] },
    200,
  ],
  [
    "failed discovery",
    discoveryUrl,
    { resource: resource.origin, authorization_servers: [issuer] },
    500,
  ],
  [
    "inline credentials",
    discoveryUrl,
    { resource: resource.origin, authorization_servers: ["http://user:pass@localhost:47811"] },
    200,
  ],
  [
    "remote resource",
    "https://example.com/.well-known/oauth-protected-resource",
    { resource: resource.origin, authorization_servers: [issuer] },
    200,
  ],
] as const) {
  test(`${name} cannot grant local OAuth egress`, async () => {
    const scope = new LocalOAuthScope(resource);
    await scope.observeResponse(url, Response.json(body, { status }));
    expect(scope.forTarget(`${issuer}/token`)).toEqual(resource);
  });
}

test("only the selected issuer is granted and connector TLS exceptions stay at the connector", async () => {
  const scope = new LocalOAuthScope(resource);
  await scope.observeResponse(
    discoveryUrl,
    Response.json({
      resource: resource.origin,
      authorization_servers: [issuer, "http://localhost:47812"],
    }),
  );
  expect(scope.forTarget(`${issuer}/token`)).toEqual({ origin: issuer });
  expect(scope.forTarget("http://localhost:47812/token")).toEqual(resource);
  expect(scope.forTarget("https://localhost:47811/token")).toEqual(resource);
});

test("a remote connector cannot acquire a local scope", async () => {
  const scope = new LocalOAuthScope(undefined);
  await scope.observeResponse(
    discoveryUrl,
    Response.json({ resource: resource.origin, authorization_servers: [issuer] }),
  );
  expect(scope.forTarget(`${issuer}/token`)).toBeUndefined();
});
