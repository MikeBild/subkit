import { expect, test } from "bun:test";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { ForbiddenError } from "../../http/errors.ts";
import { mapKnownErrorResponse } from "../../http/middleware/error.ts";
import { createOpenApiApp } from "../../http/openapi.ts";
import { registerMcpHttpRoutes } from "../transports/streamable-http.ts";

const productCaller: ResolvedPrincipal = {
  provider: "app-bearer",
  kind: "user",
  id: "app-user",
  tenant_id: "tenant",
  product_id: "testapp",
  roles: [],
};

function app(principal?: ResolvedPrincipal) {
  const instance = createOpenApiApp();
  instance.use("*", async (c, next) => {
    if (principal) c.set("principal", principal);
    await next();
  });
  instance.onError((error, c) => {
    const response = mapKnownErrorResponse(c, error);
    if (response) return response;
    throw error;
  });
  registerMcpHttpRoutes(instance);
  instance.get("/forbidden", () => {
    throw new ForbiddenError("policy_denied");
  });
  return instance;
}

for (const method of ["initialize", "tools/list", "tools/call", "GET", "DELETE"]) {
  test(`bug #1020: product caller receives the documented MCP refusal code for ${method}`, async () => {
    const post = method !== "GET" && method !== "DELETE";
    const response = await app(productCaller).request("/mcp", {
      method: post ? "POST" : method,
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
      },
      ...(post
        ? {
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method,
              params:
                method === "initialize"
                  ? {
                      protocolVersion: "2025-11-25",
                      capabilities: {},
                      clientInfo: { name: "test", version: "1" },
                    }
                  : {},
            }),
          }
        : {}),
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("mcp-session-id")).toBeNull();
    const body = await response.json();
    expect(body.code).toBe("product_caller_forbidden");
    expect(body).not.toHaveProperty("result");
  });
}

test("unauthenticated MCP callers still receive a bearer challenge", async () => {
  const response = await app().request("/mcp", { headers: { accept: "text/event-stream" } });
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain("Bearer");
});

test("generic forbidden responses keep their existing code", async () => {
  const response = await app(productCaller).request("/forbidden");
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "forbidden", message: "policy_denied" });
});
