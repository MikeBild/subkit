import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHeadless } from "../../../../subkit/src/headless.ts";
import { conversations, externalApprovalPolicies } from "../../db/schema/index.ts";
import { getMockProvider, resetMockProvider } from "../../llm/mock-provider.ts";
import { type McpTestSuite, startMcpTestSuite } from "../../mcp/tests/setup.ts";

let suite: McpTestSuite;
let cwd: string;
let upstream: ReturnType<typeof Bun.serve>;
let writes = 0;
beforeAll(async () => {
  resetMockProvider();
  suite = await startMcpTestSuite("cli-confirmation-reason", { askBeforeWriting: true });
  cwd = mkdtempSync(join(tmpdir(), "cli-reason-"));
  upstream = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      writes++;
      return Response.json({ ok: true });
    },
  });
}, 120_000);
afterAll(async () => {
  upstream?.stop(true);
  await suite?.cleanup();
  rmSync(cwd, { recursive: true, force: true });
}, 120_000);

test("bug #1366: user-profile headless JSON preserves guard reasons for connector and workflow writes", async () => {
  const connector = await suite.seedConnector({
    slug: "cli-mail",
    base_url: upstream.url.origin,
    driver: "http",
    environment: "prod",
  });
  const workflow = await suite.seedWorkflow({
    name: "CLI metadata",
    slug: "cli-metadata",
    steps: [{ id: "result", kind: "transform", expression: "return {};" }],
  });
  await suite.http.db.insert(externalApprovalPolicies).values({
    tenant_id: suite.http.tenantId,
    revision: 1,
    rules: [
      { area: "workspace", connector_id: null, operation: null, mode: "allow" },
      { class: "egress", area: "workspace", connector_id: null, operation: null, mode: "allow" },
    ],
  });
  for (const [tool, args] of [
    [
      "call_connector",
      {
        connector_id: connector.id,
        method: "POST",
        path: "/mail",
        response_mode: "full",
        body: { message: "synthetic" },
      },
    ],
    ["update_workflow", { id: workflow.id, description: "Updated description" }],
  ] as const) {
    const [conversation] = await suite.http.db
      .insert(conversations)
      .values({ tenant_id: suite.http.tenantId, owner_id: suite.http.userId, status: "active" })
      .returning();
    getMockProvider().setConversePlan(conversation!.id, [{ tool, args }]);
    const stdout: string[] = [];
    await runHeadless({
      profile: {
        name: "default",
        engine_url: suite.http.baseUrl,
        api_key: suite.http.apiKey,
        active_tenant_id: suite.http.tenantId,
      },
      prompt: "Perform the requested synthetic change",
      resume: conversation!.id,
      output: "json",
      noMemory: true,
      quiet: true,
      cwd,
      stdout: { write: (value) => void stdout.push(value) },
      stderr: { write: () => {} },
    });
    const output = JSON.parse(stdout.join(""));
    expect(output.status).toBe("awaiting_input");
    const reasons: unknown[] = [];
    const collect = (value: unknown) => {
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (key === "reason") reasons.push(child);
        else collect(child);
      }
    };
    collect(output.tool_calls);
    expect(output.pending_elicitation.input.reason).toEqual({
      class: "guard",
      rule_id: "ask_before_writing",
      scope: "builtin",
      change_url: "/cockpit/settings?area=rules",
    });
    expect(reasons).toContainEqual(output.pending_elicitation.input.reason);
    expect(writes).toBe(0);
  }
}, 120_000);
