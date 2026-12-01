import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { connectors, executions, externalMcpTasks } from "../../db/schema/index.ts";
import { externalMcpInputRevision } from "../../execution/persistence/external-mcp-task-input.ts";
import { createWorkflowRow } from "../../execution/tests/setup.ts";
import { createHttpTestServer, type HttpTestServer } from "./setup.ts";

let ctx: HttpTestServer;
let executionId: string;
let taskId: string;
const request = {
  method: "elicitation/create",
  params: {
    mode: "form",
    message: "Choose a region",
    requestedSchema: {
      type: "object",
      properties: { region: { type: "string", title: "Region" } },
      required: ["region"],
    },
  },
};

function key(secret: string) {
  return {
    prefix: secret.slice(0, 12),
    token_sha256: createHash("sha256").update(secret).digest("hex"),
  };
}

beforeAll(async () => {
  ctx = await createHttpTestServer("external-mcp-task-input");
  const { workflow_id, version_id } = await createWorkflowRow(
    { testDb: ctx.testDb, tenantId: ctx.tenantId, cleanup: ctx.cleanup },
    {
      name: "External task question",
      steps: [
        { id: "wait", kind: "transform", language: "javascript", expression: "return null;" },
      ],
    },
  );
  const [execution] = await ctx.db
    .insert(executions)
    .values({
      tenant_id: ctx.tenantId,
      workflow_id,
      workflow_version_id: version_id,
      status: "waiting_for_mcp_task",
      request_source: "api",
      execution_mode: "prod",
    })
    .returning();
  if (!execution) throw new Error("execution fixture missing");
  executionId = execution.id;
  const [connector] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenantId,
      slug: "external-question",
      display_name: "External question",
      driver: "mcp",
      environment: "prod",
      auth_type: "none",
      config: { mcp: { transport: "http" } },
    })
    .returning();
  if (!connector) throw new Error("connector fixture missing");
  const [task] = await ctx.db
    .insert(externalMcpTasks)
    .values({
      tenant_id: ctx.tenantId,
      connector_id: connector.id,
      execution_id: execution.id,
      step_key: "wait",
      remote_task_id: "remote-question",
      status: "input_required",
      input_requests: { "question-1": request },
    })
    .returning();
  if (!task) throw new Error("task fixture missing");
  taskId = task.id;
});

afterAll(async () => ctx.cleanup());

test("read permission does not grant an external MCP task answer", async () => {
  const secret = "wf_live_read_only_external_task_input";
  const readOnlyKey = key(secret);
  await ctx.db.execute(sql`
    INSERT INTO subkit.api_keys (tenant_id, user_id, prefix, token_sha256, scopes)
    VALUES (${ctx.tenantId}, ${ctx.userId}, ${readOnlyKey.prefix}, ${readOnlyKey.token_sha256}, ${JSON.stringify(["execution:read"])}::jsonb)
  `);
  const list = await fetch(`${ctx.baseUrl}/v1/executions/${executionId}/mcp-task-inputs`, {
    headers: { authorization: `Bearer ${secret}` },
  });
  expect(list.status).toBe(200);
  const submit = await fetch(
    `${ctx.baseUrl}/v1/executions/${executionId}/mcp-task-inputs/${taskId}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        input_request_id: "question-1",
        input_request_revision: externalMcpInputRevision(request),
        input: { action: "accept", content: { region: "eu" } },
      }),
    },
  );
  expect(submit.status).toBe(403);
});

test("answers are bound to the current request id and revision", async () => {
  const post = (input_request_id: string, input_request_revision: string) =>
    fetch(`${ctx.baseUrl}/v1/executions/${executionId}/mcp-task-inputs/${taskId}`, {
      method: "POST",
      headers: { authorization: `Bearer ${ctx.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        input_request_id,
        input_request_revision,
        input: { action: "accept", content: { region: "eu" } },
      }),
    });
  expect((await post("other-question", externalMcpInputRevision(request))).status).toBe(409);
  expect((await post("question-1", "0".repeat(64))).status).toBe(409);
  const [task] = await ctx.db
    .select({ status: externalMcpTasks.status, input_requests: externalMcpTasks.input_requests })
    .from(externalMcpTasks)
    .where(and(eq(externalMcpTasks.id, taskId), eq(externalMcpTasks.execution_id, executionId)));
  expect(task).toMatchObject({
    status: "input_required",
    input_requests: { "question-1": request },
  });
});
