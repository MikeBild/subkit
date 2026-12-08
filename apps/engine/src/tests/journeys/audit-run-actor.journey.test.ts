import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditAwait } from "../../audit/audit.ts";
import { executions, workflows } from "../../db/schema/index.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

let ctx: JourneyCtx;
let workflowId = "";
let versionId = "";

interface RunContext {
  execution_id: string;
  workflow_id: string | null;
  workflow_name: string | null;
  workflow_version_id: string | null;
  workflow_version: number | null;
  trigger: string;
  actor_type: string;
  actor_id: string | null;
}

interface Entry {
  id: string;
  action: string;
  actor_type: string;
  actor_id: string | null;
  execution_id: string | null;
  run: RunContext | null;
}

async function execution(values: Partial<typeof executions.$inferInsert>): Promise<string> {
  const [row] = await ctx.db
    .insert(executions)
    .values({
      tenant_id: ctx.tenantId,
      workflow_id: workflowId,
      workflow_version_id: versionId,
      source_kind: "saved",
      status: "succeeded",
      execution_mode: "prod",
      request_source: "queue",
      ...values,
    })
    .returning({ id: executions.id });
  if (!row) throw new Error("execution fixture missing");
  return row.id;
}

async function recordedInRun(executionId: string): Promise<{ connector: string; vault: string }> {
  const vault = await auditAwait(
    {
      tenant_id: ctx.tenantId,
      actor_type: "unknown",
      actor_id: null,
      action: "vault.item.used",
      resource_type: "vault_item",
      resource_id: "013aed80-b8c5-4831-80ad-52ec4201715e",
      metadata: { request_source: "queue", execution_id: executionId },
    },
    ctx.db,
  );
  const connector = await auditAwait(
    {
      tenant_id: ctx.tenantId,
      actor_type: "unknown",
      actor_id: null,
      action: "connector.invoked",
      resource_type: "connector",
      resource_id: "66cf3d89-67f6-4e40-8d01-c1ec19fcf082",
      metadata: { request_source: "queue", execution_id: executionId },
    },
    ctx.db,
  );
  return { connector: connector.id, vault: vault.id };
}

async function listed(executionId: string): Promise<Entry[]> {
  const res = await journeyFetch(ctx, `/v1/audit-log?execution_id=${executionId}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { items: Entry[] }).items;
}

async function single(id: string): Promise<Entry> {
  const res = await journeyFetch(ctx, `/v1/audit-log/${id}`);
  expect(res.status).toBe(200);
  return (await res.json()) as Entry;
}

describe("audit entries recorded inside a run name the run they act for", () => {
  beforeAll(async () => {
    ctx = await createJourneyCtx("audit-run-actor");
    const res = await journeyFetch(ctx, "/v1/workflows", {
      method: "POST",
      body: JSON.stringify({
        name: "Wetter abrufen",
        slug: "wetter-abrufen",
        steps: [{ kind: "transform", id: "t1", expression: '"ok"' }],
      }),
    });
    expect(res.status).toBe(201);
    workflowId = ((await res.json()) as { id: string }).id;
    const [workflow] = await ctx.db
      .select({ version: workflows.current_version_id })
      .from(workflows)
      .where(and(eq(workflows.tenant_id, ctx.tenantId), eq(workflows.id, workflowId)));
    if (!workflow?.version) throw new Error("workflow version missing");
    versionId = workflow.version;
  }, JOURNEY_HOOK_TIMEOUT);

  afterAll(async () => {
    if (ctx?.cleanup) await ctx.cleanup();
  }, JOURNEY_HOOK_TIMEOUT);

  test("a scheduled run's recorded connector call and vault use show the schedule of the workflow", async () => {
    const executionId = await execution({
      caller_context: null,
      caller_origin: "trusted_system",
      origin_source: "scheduler",
    });
    const ids = await recordedInRun(executionId);
    const expected = {
      execution_id: executionId,
      workflow_id: workflowId,
      workflow_name: "Wetter abrufen",
      workflow_version_id: versionId,
      workflow_version: 1,
      trigger: "schedule",
      actor_type: "system",
      actor_id: null,
    };
    const entries = await listed(executionId);
    expect(entries.map((entry) => [entry.action, entry.run])).toEqual([
      ["connector.invoked", expected],
      ["vault.item.used", expected],
    ]);
    const detail = await single(ids.connector);
    expect(detail.run).toEqual(expected);
    expect(detail.actor_type).toBe("unknown");
  });

  test("a run a person started shows that person as the principal of its recorded entries", async () => {
    const executionId = await execution({
      caller_context: {
        tenantId: ctx.tenantId,
        principalId: ctx.userId,
        principalKind: "user",
        provider: "api_key",
        productId: null,
      },
      caller_origin: "principal",
      origin_source: "ui",
    });
    const ids = await recordedInRun(executionId);
    const detail = await single(ids.vault);
    expect(detail.run).toMatchObject({
      trigger: "person",
      actor_type: "user",
      actor_id: ctx.userId,
      workflow_name: "Wetter abrufen",
    });
  });

  test("an entry outside any run carries no run", async () => {
    const outside = await auditAwait(
      {
        tenant_id: ctx.tenantId,
        actor_type: "user",
        actor_id: ctx.userId,
        action: "workflow.updated",
        resource_type: "workflow",
        resource_id: workflowId,
      },
      ctx.db,
    );
    expect((await single(outside.id)).run).toBeNull();
  });
});
