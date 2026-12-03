import { expect, test } from "bun:test";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { mapKnownErrorResponse } from "../../http/middleware/error.ts";
import { createOpenApiApp } from "../../http/openapi.ts";
import { registerMcpHttpRoutes } from "../transports/streamable-http.ts";

const productCaller: ResolvedPrincipal = {
  provider: "oidc_bearer",
  kind: "user",
  id: "app-user",
  tenant_id: "app-tenant",
  product_id: "testapp",
  roles: [],
};

function appFor(principal?: ResolvedPrincipal) {
  const app = createOpenApiApp();
  app.use("*", async (c, next) => {
    if (principal) c.set("principal", principal);
    await next();
  });
  app.onError((error, c) => {
    const response = mapKnownErrorResponse(c, error);
    if (response) return response;
    throw error;
  });
  registerMcpHttpRoutes(app);
  return app;
}

for (const method of ["initialize", "tools/list", "tools/call"]) {
  test(`bug #1020: product caller receives the documented MCP refusal code for ${method}`, async () => {
    const response = await appFor(productCaller).request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
    });
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.code).toBe("product_caller_forbidden");
    expect(body).not.toHaveProperty("result");
    expect(response.headers.get("mcp-session-id")).toBeNull();
  });
}

for (const method of ["GET", "DELETE"]) {
  test(`bug #1020: product caller receives the documented MCP refusal code for ${method}`, async () => {
    const response = await appFor(productCaller).request("/mcp", {
      method,
      headers: { accept: "text/event-stream" },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "product_caller_forbidden" });
  });
}

test("unauthenticated MCP callers still receive the bearer challenge", async () => {
  const response = await appFor().request("/mcp");
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ code: "unauthorized" });
  expect(response.headers.get("www-authenticate")).toContain("Bearer");
});
