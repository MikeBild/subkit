import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { executionSteps, executions, tenants, workflows } from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { EngineClient } from "../../../engine-client/index.ts";
import { adminPrincipal } from "../../../test-helpers/principals.ts";
import { createEmptyDraftDocument, withFocusedExecution } from "../../authoring-state/index.ts";
import type { DraftDocument } from "../../types.ts";
import { diagnoseLatestExecutionTool } from "../diagnose-latest-execution.ts";
import type { ToolContext } from "../index.ts";
import { inspectExecutionTool } from "../inspect-execution.ts";

let ctx: TestDb;
let tenant_id: string;
let foreign_tenant_id: string;

beforeAll(async () => {
  ctx = await createTestDb("inspect_execution");
  const [t] = await ctx.db
    .insert(tenants)
    .values({ slug: "t-inspect-exec-whole", display_name: "T1" })
    .returning();
  tenant_id = t!.id;
  const [t2] = await ctx.db
    .insert(tenants)
    .values({ slug: "t-foreign-exec-whole", display_name: "T2" })
    .returning();
  foreign_tenant_id = t2!.id;
}, 30_000);

afterAll(async () => {
  await ctx.cleanup();
}, 30_000);

function makeCtx(): ToolContext & { draft: DraftDocument } {
  let draft = createEmptyDraftDocument();
  return {
    db: ctx.db,
    tenant_id,
    conversation_id: crypto.randomUUID(), // allow-random: shape-only test
    actor_id: null,
    principal: adminPrincipal(tenant_id),
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({ tenant_id, actor_id: null, db: ctx.db }),
    getDraft: () => draft,
    setDraft: async (next) => {
      draft = next;
    },
    get draft() {
      return draft;
    },
  } as ToolContext & { draft: DraftDocument };
}

async function seedExecution(opts: {
  tenant: string;
  status?: "succeeded" | "failed";
  steps: Array<{
    step_key: string;
    kind?: string;
    status?: string;
    output_preview?: unknown;
    request_meta?: Record<string, unknown>;
  }>;
}): Promise<string> {
  const [exec] = await ctx.db
    .insert(executions)
    .values({
      tenant_id: opts.tenant,
      status: opts.status ?? "succeeded",
      source_kind: "draft",
      request_source: "test",
      execution_mode: "dev",
    })
    .returning();
  if (!exec) throw new Error("seed execution failed");
  let idx = 0;
  for (const s of opts.steps) {
    await ctx.db.insert(executionSteps).values({
      tenant_id: opts.tenant,
      execution_id: exec.id,
      step_key: s.step_key,
      step_index: idx++,
      kind: s.kind ?? "request",
      status: s.status ?? "succeeded",
      duration_ms: 7,
      ...(s.output_preview !== undefined ? { output_preview: s.output_preview } : {}),
      ...(s.request_meta !== undefined ? { request_meta: s.request_meta } : {}),
    });
  }
  return exec.id;
}

describe("inspect_execution · whole-execution diagnosis", () => {
  test("recognizes persisted held requests even when output has no warnings", async () => {
    const execution_id = await seedExecution({
      tenant: tenant_id,
      steps: [
        {
          step_key: "send",
          output_preview: null,
          request_meta: { driver: "http", extras: { held: true } },
        },
      ],
    });
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id });
    const data = result.data as {
      diagnosis: { reason: string; warning_sources: Array<{ code: string }> };
    };
    expect(data.diagnosis.reason).toContain("not performed");
    expect(data.diagnosis.reason).toContain("not evidence of live execution");
    expect(data.diagnosis.warning_sources[0]?.code).toBe("held_preview_no_writes");
  });

  test("does not report clean verification when a continued step failed", async () => {
    const execution_id = await seedExecution({
      tenant: tenant_id,
      steps: [
        { step_key: "read_ingest", status: "failed" },
        { step_key: "result", status: "succeeded" },
      ],
    });
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id });
    const data = result.data as { diagnosis: { reason: string } };
    expect(data.diagnosis.reason).toContain("1 step failed");
    expect(data.diagnosis.reason).toContain("not a successful verification");
    expect(data.diagnosis.reason).not.toContain("no warnings");
  });

  test("does not claim skipped actions were verified", async () => {
    const execution_id = await seedExecution({
      tenant: tenant_id,
      steps: [
        { step_key: "read", status: "succeeded" },
        { step_key: "publish", status: "skipped" },
      ],
    });
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id });
    const data = result.data as { diagnosis: { reason: string } };
    expect(data.diagnosis.reason).toContain("1 skipped step");
    expect(data.diagnosis.reason).toContain("not verified or performed");
  });

  test("returns {execution, diagnosis} with per-step diagnosis for an explicit id", async () => {
    const execution_id = await seedExecution({
      tenant: tenant_id,
      steps: [
        { step_key: "fetch", kind: "request", status: "succeeded" },
        {
          step_key: "shape",
          kind: "transform",
          status: "succeeded",
          output_preview: { value: { ok: true }, warnings: [{ code: "loop_truncated" }] },
        },
      ],
    });
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id });
    expect(result.ok).toBe(true);
    const data = result.data as {
      execution: { execution_id: string; status: string; environment: string };
      diagnosis: {
        reason: string;
        steps: Array<{ step_key: string; status: string }>;
        warning_sources: Array<{ step_key: string; code: string; identifier: string | null }>;
      };
    };
    expect(data.execution.execution_id).toBe(execution_id);
    expect(data.execution.status).toBe("succeeded");
    expect(data.execution.environment).toBe("dev");
    expect(data.diagnosis.steps.map((s) => s.step_key)).toEqual(["fetch", "shape"]);
    expect(data.diagnosis.warning_sources).toEqual([
      { step_key: "shape", code: "loop_truncated", identifier: null },
    ]);
  });

  test("an unbound conversation resolves the tenant's most recent execution when execution_id is omitted", async () => {
    const latest = await seedExecution({
      tenant: tenant_id,
      steps: [{ step_key: "latest_step" }],
    });
    const result = await inspectExecutionTool.execute(makeCtx(), {});
    expect(result.ok).toBe(true);
    const data = result.data as {
      execution: { execution_id: string };
      inspected: { selected_by: string };
    };
    expect(data.execution.execution_id).toBe(latest);
    expect(data.inspected.selected_by).toBe("tenant_latest");
  });

  test("execution_not_found for a foreign-tenant execution id", async () => {
    const foreign = await seedExecution({
      tenant: foreign_tenant_id,
      steps: [{ step_key: "foreign_step" }],
    });
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id: foreign });
    expect(result.ok).toBe(false);
    expect((result.data as { error_code: string }).error_code).toBe("execution_not_found");
  });

  test("no_executions when the tenant has run nothing", async () => {
    const [t3] = await ctx.db
      .insert(tenants)
      .values({ slug: "t-empty-exec", display_name: "T3" })
      .returning();
    const emptyCtx = { ...makeCtx(), tenant_id: t3!.id } as ToolContext;
    const result = await inspectExecutionTool.execute(emptyCtx, {});
    expect(result.ok).toBe(false);
    expect((result.data as { error_code: string }).error_code).toBe("no_executions");
  });
});

describe("inspect_execution · a bound conversation never inspects another workflow's run", () => {
  test("a bound workflow without runs is no_executions for that workflow, not the tenant's newest run", async () => {
    await seedExecution({ tenant: tenant_id, status: "failed", steps: [{ step_key: "other" }] });
    const [wf] = await ctx.db
      .insert(workflows)
      .values({ tenant_id, slug: "never-ran", name: "Never ran", lifecycle: "active" })
      .returning();
    const toolCtx = { ...makeCtx(), workflow_id: wf!.id } as ToolContext;
    const result = await inspectExecutionTool.execute(toolCtx, {});
    expect(result.ok).toBe(false);
    expect(result.data).toMatchObject({
      error_code: "no_executions",
      workflow_id: wf!.id,
      workflow_slug: "never-ran",
    });
  });

  test("a focused run of a different workflow than the bound one is ignored", async () => {
    const [bound] = await ctx.db
      .insert(workflows)
      .values({ tenant_id, slug: "bound-one", name: "Bound", lifecycle: "active" })
      .returning();
    const [other] = await ctx.db
      .insert(workflows)
      .values({ tenant_id, slug: "other-one", name: "Other", lifecycle: "active" })
      .returning();
    const [boundRun] = await ctx.db
      .insert(executions)
      .values({
        tenant_id,
        workflow_id: bound!.id,
        status: "failed",
        source_kind: "saved",
        request_source: "test",
        execution_mode: "dev",
      })
      .returning();
    const [otherRun] = await ctx.db
      .insert(executions)
      .values({
        tenant_id,
        workflow_id: other!.id,
        status: "failed",
        source_kind: "saved",
        request_source: "test",
        execution_mode: "dev",
      })
      .returning();
    const base = makeCtx();
    const draft = withFocusedExecution(createEmptyDraftDocument(), {
      execution_id: otherRun!.id,
      workflow_id: other!.id,
      workflow_version_id: null,
      status: "failed",
      environment: "dev",
      warnings_count: 0,
      recorded_at: "2026-09-01T00:00:00.000Z",
      diagnosis_available: true,
    });
    const toolCtx = { ...base, workflow_id: bound!.id, getDraft: () => draft } as ToolContext;
    const result = await inspectExecutionTool.execute(toolCtx, {});
    expect(result.ok).toBe(true);
    expect((result.data as { inspected: unknown }).inspected).toMatchObject({
      execution_id: boundRun!.id,
      workflow_slug: "bound-one",
      selected_by: "bound_workflow_latest",
    });
  });
});

describe("inspect_execution · bug #1676: a sensitive run names its recorded failure", () => {
  const MARKER = "SECRET-CUSTOMER-7731";

  async function seedSensitiveSchemaViolation(): Promise<string> {
    const started = new Date("2026-12-23T06:00:00.000Z");
    const finished = new Date("2026-12-23T06:00:04.000Z");
    const [exec] = await ctx.db
      .insert(executions)
      .values({
        tenant_id,
        status: "failed",
        source_kind: "draft",
        request_source: "test",
        execution_mode: "dev",
        started_at: started,
        finished_at: finished,
        failure: {
          step_id: "summarize",
          error_code: "model_output_invalid",
          error_message: "Sensitive execution failed.",
        },
        input: { $sensitive: true, ciphertext: "c2VhbGVk", iv: "aXY=", auth_tag: "dGFn" },
      })
      .returning();
    if (!exec) throw new Error("seed execution failed");
    await ctx.db.insert(executionSteps).values([
      {
        tenant_id,
        execution_id: exec.id,
        step_key: "fetch",
        step_index: 0,
        kind: "request",
        status: "succeeded",
        duration_ms: 5,
        started_at: started,
        output_preview: { value: { customer: MARKER } },
      },
      {
        tenant_id,
        execution_id: exec.id,
        step_key: "summarize",
        step_index: 1,
        kind: "model",
        status: "failed",
        duration_ms: 9,
        started_at: new Date("2026-12-23T06:00:01.000Z"),
        error: { code: "model_output_invalid", message: "Sensitive execution failed." },
        request_meta: {
          driver: "sensitive",
          model: { schema_violations: [{ path: "/items", keyword: "maxItems" }] },
        },
      },
    ]);
    return exec.id;
  }

  test("returns the failed step, cause class, schema path and rule, counts and timestamps without content", async () => {
    const execution_id = await seedSensitiveSchemaViolation();
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id });
    expect(result.ok).toBe(true);
    const data = result.data as {
      content_withheld: boolean;
      inspected: { execution_id: string };
      execution: { status: string; started_at: string | null; finished_at: string | null };
      outcome: {
        kind: string;
        failed_step: { step_key: string; kind: string } | null;
        cause_class: string | null;
        error_code: string | null;
        model?: { schema_violations?: Array<{ path: string; keyword: string }> };
        steps: { total: number; succeeded: number; failed: number };
      };
      diagnosis?: unknown;
    };
    expect(data.content_withheld).toBe(true);
    expect(data.inspected.execution_id).toBe(execution_id);
    expect(data.execution.status).toBe("failed");
    expect(data.execution.started_at).toBe("2026-12-23T06:00:00.000Z");
    expect(data.execution.finished_at).toBe("2026-12-23T06:00:04.000Z");
    expect(data.outcome.kind).toBe("failed");
    expect(data.outcome.failed_step).toEqual({ step_key: "summarize", kind: "model" });
    expect(data.outcome.cause_class).not.toBeNull();
    expect(data.outcome.error_code).toBe("model_output_invalid");
    expect(data.outcome.model?.schema_violations).toEqual([
      { path: "/items", keyword: "maxItems" },
    ]);
    expect(data.outcome.steps).toMatchObject({ total: 2, succeeded: 1, failed: 1 });
    expect(data.diagnosis).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(MARKER);
    expect(JSON.stringify(result)).not.toContain("c2VhbGVk");
  });

  test("tells the chat to name only the recorded cause and not to speculate", async () => {
    const execution_id = await seedSensitiveSchemaViolation();
    const result = await inspectExecutionTool.execute(makeCtx(), { execution_id });
    const note = (result.data as { note?: string }).note ?? "";
    expect(note).toContain("recorded");
    expect(note.toLowerCase()).toContain("do not speculate");
  });
});

describe("diagnose_latest_execution · delegates to the shared builder", () => {
  test("still produces a successful lifecycle payload on the chat surface", async () => {
    const execution_id = await seedExecution({
      tenant: tenant_id,
      steps: [{ step_key: "only_step", kind: "request", status: "succeeded" }],
    });
    const toolCtx = makeCtx();
    const result = await diagnoseLatestExecutionTool.execute(toolCtx, { execution_id });
    expect(result.ok).toBe(true);
    expect(toolCtx.draft.state?.latest_diagnosis?.execution_id).toBe(execution_id);
  });
});
