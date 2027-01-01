import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { PROFILE_MODES, type SwitchableApprovalClass } from "@shared/approval-classes.ts";
import { and, eq } from "drizzle-orm";
import { taskBody } from "../../api/operations/tests/task-golden-world.ts";
import { auditLog, executions } from "../../db/schema/index.ts";
import { changeApprovalClasses } from "../../identity/persistence/approval-classes.ts";
import { seedWorkflow } from "../../test-helpers/seed.ts";
import { grantApproval } from "../../tools/approval.ts";
import { type McpTestSuite, startMcpTestSuite } from "./setup.ts";

let suite: McpTestSuite;
let key = "";
let limited = "";

beforeAll(async () => {
  suite = await startMcpTestSuite("run-control");
  key = (await suite.issueApiKey(["*"])).plaintext;
  limited = (await suite.issueApiKey(["execution:read", "task:read"])).plaintext;
}, 120_000);

afterAll(async () => {
  await suite.cleanup();
});

beforeEach(() => allow());

async function allow(...classes: SwitchableApprovalClass[]) {
  await changeApprovalClasses(suite.http.db, {
    tenant_id: suite.http.tenantId,
    next: {
      ...PROFILE_MODES.careful,
      ...Object.fromEntries(classes.map((id) => [id, "allow" as const])),
    },
    actor_id: suite.http.userId,
  });
}

async function call(name: string, args: Record<string, unknown>, apiKey = key) {
  const client = await suite.connectWithApiKey(apiKey);
  try {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as Array<{ text: string }>;
    return JSON.parse(content[0]?.text ?? "{}") as Record<string, unknown>;
  } finally {
    await client.close();
  }
}

async function http(method: string, path: string, body?: unknown, apiKey = key) {
  const res = await fetch(`${suite.http.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
  };
}

async function queuedRun(): Promise<string> {
  const { workflow, version } = await seedWorkflow(suite.http.db, {
    tenant_id: suite.http.tenantId,
  });
  const [row] = await suite.http.db
    .insert(executions)
    .values({
      tenant_id: suite.http.tenantId,
      workflow_id: workflow.id,
      workflow_version_id: version.id,
      request_source: "api",
      execution_mode: "dev",
      status: "queued",
    })
    .returning({ id: executions.id });
  if (!row) throw new Error("execution was not seeded");
  return row.id;
}

async function task(): Promise<string> {
  const created = await http("POST", "/v1/tasks", taskBody());
  expect(created.status).toBe(201);
  return created.body.id as string;
}

const statusOf = async (id: string) => (await http("GET", `/v1/executions/${id}`)).body.status;
const pausedAt = async (id: string) => (await http("GET", `/v1/tasks/${id}`)).body.paused_at;

async function skippedClasses(tool: string): Promise<unknown[]> {
  const rows = await suite.http.db
    .select({ metadata: auditLog.metadata })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, suite.http.tenantId),
        eq(auditLog.action, "approval.skipped_by_policy"),
      ),
    );
  return rows
    .map((row) => row.metadata as Record<string, unknown>)
    .filter((metadata) => metadata.tool === tool)
    .map((metadata) => metadata.reason);
}

describe("stopping a run and pausing a task over a real MCP connection", () => {
  test("AC-6: abort_execution asks as “Rerunning and stopping runs” and runs after the confirmation", async () => {
    await allow("subkit_changes");
    const id = await queuedRun();
    const pending = await call("abort_execution", { execution_id: id });
    expect(pending).toMatchObject({
      status: "needs_confirm",
      reason: { rule_id: "approvals.classes.runs" },
    });
    expect(JSON.stringify(pending)).toContain("steps that already ran are not undone");
    expect(await statusOf(id)).toBe("queued");
    const granted = await grantApproval({
      db: suite.http.db,
      tenant_id: suite.http.tenantId,
      approval_id: pending.tool_call_id as string,
      granted_by_user_id: suite.http.userId,
      via: "portal",
    });
    expect(granted.ok).toBe(true);
    expect(
      await call("confirm_tool_call", {
        tool: "abort_execution",
        confirm_id: pending.tool_call_id,
      }),
    ).toMatchObject({ outcome: "stopped", status: "aborted" });
    expect(await statusOf(id)).toBe("aborted");
  });

  test("AC-6: abort_execution runs without a question when its class allows it, and is audited", async () => {
    await allow("runs");
    const id = await queuedRun();
    expect(await call("abort_execution", { execution_id: id })).toMatchObject({
      outcome: "stopped",
    });
    expect(await statusOf(id)).toBe("aborted");
    expect(await skippedClasses("abort_execution")).toEqual(["runs"]);
  });

  test("AC-6: pause_task and resume_task follow “Changes in SubKit”", async () => {
    const id = await task();
    await allow("runs");
    for (const tool of ["pause_task", "resume_task"])
      expect(await call(tool, { task_id: id })).toMatchObject({
        status: "needs_confirm",
        reason: { rule_id: "approvals.classes.subkit_changes" },
      });
    expect(await pausedAt(id)).toBeNull();

    await allow("subkit_changes");
    expect(await call("pause_task", { task_id: id })).toMatchObject({ paused: true });
    expect(await pausedAt(id)).not.toBeNull();
    expect(await call("resume_task", { task_id: id })).toMatchObject({ paused: false });
    expect(await pausedAt(id)).toBeNull();
    for (const tool of ["pause_task", "resume_task"])
      expect(await skippedClasses(tool)).toEqual(["subkit_changes"]);
  });

  test("AC-7: a missing permission answers the code of the HTTP API", async () => {
    const [run, id] = [await queuedRun(), await task()];
    for (const [tool, args, path] of [
      ["abort_execution", { execution_id: run }, `/v1/executions/${run}/cancel`],
      ["pause_task", { task_id: id }, `/v1/tasks/${id}/pause`],
      ["resume_task", { task_id: id }, `/v1/tasks/${id}/resume`],
    ] as const) {
      const refused = await http("POST", path, undefined, limited);
      expect(refused).toMatchObject({ status: 403, body: { code: "forbidden" } });
      expect({ tool, code: (await call(tool, args, limited)).error_code }).toEqual({
        tool,
        code: refused.body.code,
      });
    }
    expect(await statusOf(run)).toBe("queued");
    expect(await pausedAt(id)).toBeNull();
  });

  test("AC-7: an unknown run or task is refused with the HTTP code instead of a question", async () => {
    const missing = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
    for (const [tool, args, path] of [
      ["abort_execution", { execution_id: missing }, `/v1/executions/${missing}/cancel`],
      ["pause_task", { task_id: missing }, `/v1/tasks/${missing}/pause`],
      ["resume_task", { task_id: missing }, `/v1/tasks/${missing}/resume`],
    ] as const) {
      const refused = await http("POST", path);
      expect(refused.status).toBe(404);
      expect((await call(tool, args)).error_code).toBe(refused.body.code);
    }
  });
});
