import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { externalApprovalPolicies } from "../../db/schema/index.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let upstream: ReturnType<typeof Bun.serve>;
let requests = 0;
beforeAll(async () => {
  suite = await startMcpTestSuite("connector-egress-http");
  upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests++;
      return Response.json({ subject: "Synthetic mail", message_id: "mail-1366" });
    },
  });
});
afterAll(async () => {
  upstream?.stop(true);
  await suite?.cleanup();
});

test("MCP Full discloses actual connector data only with Egress Allow, while Shape remains a read", async () => {
  const client = await suite.connect();
  const connector = await suite.seedConnector({
    slug: "egress-mail",
    driver: "http",
    base_url: upstream.url.origin,
    environment: "prod",
  });
  const call = (response_mode: string) =>
    client.callTool({
      name: "call_connector",
      arguments: { connector_id: connector.id, method: "GET", path: "/mail", response_mode },
    });
  const envelope = (value: Awaited<ReturnType<typeof call>>) => {
    const content = value.content as Array<{ type: string; text?: string }>;
    return JSON.parse(content[0]?.text ?? "{}");
  };
  const pending = envelope(await call("full"));
  expect(pending).toMatchObject({
    status: "needs_confirm",
    reason: {
      class: "egress",
      rule_id: "egress|workspace|*|*",
      scope: "workspace",
      change_url: "/cockpit/settings?area=rules&rule_id=egress%7Cworkspace%7C*%7C*",
    },
  });
  expect(requests).toBe(0);
  const shape = envelope(await call("shape"));
  expect(shape.status).not.toBe("needs_confirm");
  expect(JSON.stringify(shape)).not.toContain("Synthetic mail");
  expect(requests).toBe(1);
  await suite.http.db.insert(externalApprovalPolicies).values({
    tenant_id: suite.http.tenantId,
    revision: 1,
    rules: [
      { area: "workspace", connector_id: null, operation: null, mode: "allow" },
      {
        class: "egress",
        area: "http",
        connector_id: connector.id,
        operation: `GET ${upstream.url.origin}/mail`,
        mode: "allow",
      },
    ],
  });
  const full = envelope(await call("full"));
  expect(full.status).not.toBe("needs_confirm");
  expect(JSON.stringify(full)).toContain("Synthetic mail");
  expect(JSON.stringify(full)).toContain("mail-1366");
  expect(requests).toBe(2);
  await suite.http.db
    .delete(externalApprovalPolicies)
    .where(eq(externalApprovalPolicies.tenant_id, suite.http.tenantId));
  expect(envelope(await call("full"))).toMatchObject({ status: "needs_confirm" });
  expect(requests).toBe(2);
});
