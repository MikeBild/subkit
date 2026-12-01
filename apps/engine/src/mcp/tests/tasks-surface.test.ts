import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import {
  CallToolResultSchema,
  CancelTaskResultSchema,
  ListTasksResultSchema,
  TaskSchema,
} from "@modelcontextprotocol/core/internal";
import { eq } from "drizzle-orm";
import { mcpTasks, users } from "../../db/schema/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { seedConversation as seedConversationRow, seedTenant } from "../../test-helpers/seed.ts";
import { CLIENT_CAPABILITIES } from "../client/negotiation.ts";
import { performRemoteCall } from "../client/remote-call.ts";
import { receiveTaskHandles } from "../client/task-transport.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
type Task = { taskId: string; status: string; statusMessage?: string };

function requestTask<T>(
  client: Client,
  method: string,
  params: Record<string, unknown>,
  schema: unknown,
) {
  return client.request({ method, params } as never, schema as never) as Promise<T>;
}

function listTasks(client: Client) {
  return requestTask<{ tasks: Task[] }>(client, "tasks/list", {}, ListTasksResultSchema);
}

function getTask(client: Client, taskId: string) {
  return requestTask<Task>(client, "tasks/get", { taskId }, TaskSchema);
}

function getTaskResult(client: Client, taskId: string) {
  return requestTask<{
    isError?: boolean;
    content: Array<{ type: string; text?: string }>;
    _meta?: Record<string, unknown>;
  }>(client, "tasks/result", { taskId }, CallToolResultSchema);
}

function cancelTask(client: Client, taskId: string) {
  return requestTask(client, "tasks/cancel", { taskId }, CancelTaskResultSchema);
}

let modernKey: string;

async function modernRequest(
  method: string,
  params: Record<string, unknown>,
  opts: { mcpName?: string } = {},
): Promise<{ status: number; body: { result?: Record<string, unknown>; error?: unknown } }> {
  const response = await fetch(`${suite.http.baseUrl}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${modernKey}`,
      accept: "application/json",
      "content-type": "application/json",
      "mcp-method": method,
      "mcp-protocol-version": "2026-07-28",
      ...(opts.mcpName ? { "mcp-name": opts.mcpName } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "tasks-extension-test", version: "0.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {
            extensions: { "io.modelcontextprotocol/tasks": {} },
          },
        },
      },
    }),
  });
  return {
    status: response.status,
    body: (await response.json()) as { result?: Record<string, unknown>; error?: unknown },
  };
}

beforeAll(async () => {
  suite = await startMcpTestSuite("tasks-surface", { withQueue: true });
  modernKey = (await suite.issueApiKey(["mcp:authoring"])).plaintext;
});

afterAll(async () => {
  await suite.cleanup();
});

async function seedConversation(tenantId = suite.http.tenantId): Promise<string> {
  const row = await seedConversationRow(suite.http.db, {
    tenant_id: tenantId,
    status: "active",
    draft: {},
  });
  return row.id;
}

async function seedTask(
  conversationId: string,
  overrides: Partial<{
    tenantId: string;
    result: Record<string, unknown>;
    failureReason: string;
  }> = {},
): Promise<string> {
  const [row] = await suite.http.db
    .insert(mcpTasks)
    .values({
      tenant_id: overrides.tenantId ?? suite.http.tenantId,
      conversation_id: conversationId,
      turn_seq: 1,
      kind: "start",
      actor_id: null,
      request_source: "mcp",
      user_message_id: null,
      ...(overrides.result ? { result: overrides.result } : {}),
      ...(overrides.failureReason ? { failure_reason: overrides.failureReason } : {}),
    })
    .returning({ id: mcpTasks.id });
  if (!row) throw new Error("seed mcp task failed");
  return row.id;
}

async function seedOtherTenantPrincipal(): Promise<{ apiKey: string; tenantId: string }> {
  const tenant = await seedTenant(suite.http.db, {
    slug: "tasks-other",
    display_name: "Tasks Other",
  });

  const [user] = await suite.http.db
    .insert(users)
    .values({
      tenant_id: tenant.id,
      email: "tasks-other@test.local",
      role_id: await builtinRoleId(suite.http.db, "admin"),
    })
    .returning({ id: users.id });
  if (!user) throw new Error("seed other user failed");

  const { plaintext } = await suite.issueApiKeyForTenant(tenant.id, user.id, ["*"]);
  return { apiKey: plaintext, tenantId: tenant.id };
}

describe("MCP tasks surface", () => {
  test("2026 Tasks extension advertises and returns durable task handles", async () => {
    const discovered = await modernRequest("server/discover", {});
    expect(discovered.status).toBe(200);
    expect(discovered.body.result?.capabilities).toMatchObject({
      extensions: { "io.modelcontextprotocol/tasks": {} },
    });

    const started = await modernRequest(
      "tools/call",
      {
        name: "conversation_start",
        arguments: { message: "List the available workflows." },
      },
      { mcpName: "conversation_start" },
    );
    expect(started.status).toBe(200);
    expect(started.body.result).toMatchObject({
      resultType: "task",
      taskId: expect.any(String),
      status: "working",
      ttlMs: expect.any(Number),
      pollIntervalMs: expect.any(Number),
    });
  });

  test("outbound SDK receives a task handle over Streamable HTTP", async () => {
    const client = new Client(
      { name: "subkit-wire", version: "1" },
      { capabilities: CLIENT_CAPABILITIES, versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(new URL(`${suite.http.baseUrl}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${modernKey}` } },
    });
    try {
      await client.connect(transport);
      receiveTaskHandles(transport);
      const response = await performRemoteCall(
        client,
        {
          operation: "call_tool",
          tool: "conversation_start",
          arguments: { message: "List available workflows." },
        },
        { timeout_ms: 10_000 },
      );
      expect(response.task?.task_id).toEqual(expect.any(String));
    } finally {
      await client.close();
    }
  });

  test("2026 Tasks extension projects completed state and accepts cancellation", async () => {
    const conversationId = await seedConversation();
    const completedTaskId = await seedTask(conversationId, {
      result: {
        conversation_id: conversationId,
        status: "active",
        events: [{ type: "completed" }],
      },
    });
    const completed = await modernRequest(
      "tasks/get",
      { taskId: completedTaskId },
      { mcpName: completedTaskId },
    );
    expect(completed.status).toBe(200);
    expect(completed.body.result).toMatchObject({
      resultType: "complete",
      taskId: completedTaskId,
      status: "completed",
      result: { isError: false },
    });

    const workingTaskId = await seedTask(conversationId);
    const cancelled = await modernRequest(
      "tasks/cancel",
      { taskId: workingTaskId },
      { mcpName: workingTaskId },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.result).toMatchObject({ resultType: "complete" });
  });

  test("tools/call starts a native task for a task-capable client", async () => {
    const client = await suite.connectTasks();
    const result = await client.callTool({
      name: "conversation_start",
      arguments: { message: "List the available workflows." },
      task: { ttl: 60_000 },
    });

    expect(result).toMatchObject({
      task: {
        status: "working",
        ttl: expect.any(Number),
        createdAt: expect.any(String),
        lastUpdatedAt: expect.any(String),
        pollInterval: expect.any(Number),
      },
    });
    const taskId = (result as { task?: { taskId?: unknown } }).task?.taskId;
    expect(typeof taskId).toBe("string");
    if (typeof taskId !== "string") throw new Error("native task did not include taskId");

    const task = await getTask(client, taskId);
    expect(task.taskId).toBe(taskId);
    expect(task.status).toBe("working");
  });

  test("tasks/list, tasks/get, tasks/result, and tasks/cancel work over MCP", async () => {
    const conversationId = await seedConversation();
    const completedTaskId = await seedTask(conversationId, {
      result: {
        conversation_id: conversationId,
        status: "active",
        events: [{ type: "completed" }],
      },
    });
    const workingTaskId = await seedTask(conversationId);
    const client = await suite.connect();

    const listed = await listTasks(client);
    expect(listed.tasks.map((task) => task.taskId)).toContain(completedTaskId);
    expect(listed.tasks.map((task) => task.taskId)).toContain(workingTaskId);

    const completed = await getTask(client, completedTaskId);
    expect(completed.taskId).toBe(completedTaskId);
    expect(completed.status).toBe("completed");

    const result = await getTaskResult(client, completedTaskId);
    expect(result.isError).toBe(false);
    expect(result.content[0]?.type).toBe("text");
    const first = result.content[0];
    const body = JSON.parse(
      first?.type === "text" && typeof first.text === "string" ? first.text : "{}",
    ) as {
      conversation_id?: string;
      events?: unknown[];
    };
    expect(body.conversation_id).toBe(conversationId);
    expect(Array.isArray(body.events)).toBe(true);

    const working = await getTask(client, workingTaskId);
    expect(working.status).toBe("working");
    await cancelTask(client, workingTaskId);

    const [cancelledRow] = await suite.http.db
      .select({ cancelled_at: mcpTasks.cancelled_at })
      .from(mcpTasks)
      .where(eq(mcpTasks.id, workingTaskId));
    expect(cancelledRow?.cancelled_at).toBeInstanceOf(Date);

    const cancelled = await getTask(client, workingTaskId);
    expect(cancelled.status).toBe("cancelled");
  });

  test("A4: tasks/result for a completed task carries _meta related-task taskId", async () => {
    const conversationId = await seedConversation();
    const taskId = await seedTask(conversationId, {
      result: {
        conversation_id: conversationId,
        status: "active",
        events: [{ type: "completed" }],
      },
    });
    const client = await suite.connect();

    const result = await getTaskResult(client, taskId);
    expect(result.isError).toBe(false);

    const meta = (result as { _meta?: Record<string, unknown> })._meta;
    const relatedTask = meta?.["io.modelcontextprotocol/related-task"] as
      | { taskId?: string }
      | undefined;
    expect(relatedTask?.taskId).toBe(taskId);
  });

  test("A4: tasks/result for a failed task carries _meta related-task taskId", async () => {
    const conversationId = await seedConversation();
    const taskId = await seedTask(conversationId, {
      failureReason: "simulated_worker_failure",
    });
    const client = await suite.connect();

    const result = await getTaskResult(client, taskId);
    expect(result.isError).toBe(true);

    const meta = (result as { _meta?: Record<string, unknown> })._meta;
    const relatedTask = meta?.["io.modelcontextprotocol/related-task"] as
      | { taskId?: string }
      | undefined;
    expect(relatedTask?.taskId).toBe(taskId);
  });

  test("P2: task with failure_reason derives status=failed with the failure reason as statusMessage", async () => {
    const conversationId = await seedConversation();
    const failureMsg = "connector_timeout_simulated";
    const taskId = await seedTask(conversationId, { failureReason: failureMsg });
    const client = await suite.connect();

    const task = await getTask(client, taskId);
    expect(task.status).toBe("failed");
    expect(task.statusMessage).toBe(failureMsg);
  });

  test("tasks are tenant-isolated across get/result/cancel/list", async () => {
    const conversationId = await seedConversation();
    const taskId = await seedTask(conversationId, {
      result: {
        conversation_id: conversationId,
        status: "active",
        events: [{ type: "completed" }],
      },
    });
    const other = await seedOtherTenantPrincipal();
    const otherClient = await suite.connectWithApiKey(other.apiKey);

    const listed = await listTasks(otherClient);
    expect(listed.tasks.map((task) => task.taskId)).not.toContain(taskId);

    await expect(getTask(otherClient, taskId)).rejects.toThrow(/not found/i);
    await expect(getTaskResult(otherClient, taskId)).rejects.toThrow(/not found/i);
    await expect(cancelTask(otherClient, taskId)).rejects.toThrow(/not found/i);
  });
});
