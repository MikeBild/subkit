import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, or, sql } from "drizzle-orm";
import { upsertCredential } from "../../credentials/service.ts";
import { auditLog } from "../../db/schema/audit.ts";
import { connectors } from "../../db/schema/index.ts";
import { runExecution } from "../engine.ts";
import type { RunOptions } from "../types.ts";
import {
  createEngineCtx,
  createMockServer,
  createWorkflowRow,
  type EngineTestCtx,
  jsonResponse,
  type MockServer,
} from "./setup.ts";

let ctx: EngineTestCtx;
let mock: MockServer;
let sequence = 0;
const PERSON = "00000000-0000-4000-8000-00000000a11d";

beforeAll(async () => {
  ctx = await createEngineCtx("run-audit-actor");
  mock = await createMockServer((_, res) => jsonResponse(res, 200, { ok: true }));
}, 30_000);

afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
}, 30_000);

async function runWithConnectorAndVault(options: RunOptions) {
  const slug = `run-audit-actor-${++sequence}`;
  const db = ctx.testDb.db;
  const [connector] = await db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenantId,
      slug,
      display_name: slug,
      driver: "http",
      auth_type: "query",
      environment: "dev",
      base_url: `${mock.baseUrl}/endpoint`,
    })
    .returning();
  if (!connector) throw new Error("missing connector fixture");
  await upsertCredential(
    {
      tenant_id: ctx.tenantId,
      connector_id: connector.id,
      environment: "dev",
      mode: "query",
      actor_id: null,
      value: { mode: "query", query: { appid: "run-audit-actor-value" } },
    },
    db,
  );
  const workflow = await createWorkflowRow(ctx, {
    name: slug,
    slug,
    steps: [
      { id: "fetch", kind: "request", connector_id: connector.id, method: "GET", path: "/items" },
      { id: "shape", kind: "transform", expression: '"ok"' },
    ],
  });
  const result = await runExecution({
    db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id: workflow.workflow_id },
    input: null,
    options,
  });
  const rows = await db
    .select()
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, ctx.tenantId),
        or(
          eq(auditLog.resource_id, result.execution_id),
          sql`${auditLog.metadata}->>'execution_id' = ${result.execution_id}`,
        ),
      ),
    );
  return { result, rows };
}

describe("every audit action written inside a run names an actor", () => {
  test("a scheduled run records its connector call and vault use as the engine", async () => {
    const { result, rows } = await runWithConnectorAndVault({
      caller_origin: "trusted_system",
      request_source: "scheduler",
    });
    expect(result.status).toBe("succeeded");
    const actions = new Set(rows.map((row) => row.action));
    expect(actions.has("connector.invoked")).toBe(true);
    expect(actions.has("vault.item.used")).toBe(true);
    expect(rows.filter((row) => row.actor_type === "unknown").map((row) => row.action)).toEqual([]);
    for (const row of rows.filter((entry) =>
      ["connector.invoked", "vault.item.used"].includes(entry.action),
    ))
      expect({ action: row.action, actor_type: row.actor_type, actor_id: row.actor_id }).toEqual({
        action: row.action,
        actor_type: "system",
        actor_id: null,
      });
  });

  test("a run a person started records its connector call and vault use as that person", async () => {
    const { result, rows } = await runWithConnectorAndVault({
      request_source: "ui",
      principal: {
        provider: "test",
        kind: "user",
        id: PERSON,
        tenant_id: ctx.tenantId,
        roles: [],
      },
    });
    expect(result.status).toBe("succeeded");
    expect(rows.filter((row) => row.actor_type === "unknown").map((row) => row.action)).toEqual([]);
    const named = rows.filter((row) =>
      ["connector.invoked", "vault.item.used"].includes(row.action),
    );
    expect(named.length).toBeGreaterThanOrEqual(2);
    for (const row of named)
      expect({ action: row.action, actor_type: row.actor_type, actor_id: row.actor_id }).toEqual({
        action: row.action,
        actor_type: "user",
        actor_id: PERSON,
      });
    for (const row of rows.filter((entry) => ["user", "system_account"].includes(entry.actor_type)))
      expect(row.actor_id).not.toBeNull();
  });
});
