import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { serializeStep } from "../../api/operations/execution-representation.ts";
import { _resetConfigForTests, loadConfig, setConfigKey } from "../../config/loader.ts";
import { auditLog, executionSteps, executions, llmUsage } from "../../db/schema/index.ts";
import { runExecution } from "../engine.ts";
import { deriveExecutionOutcome } from "../outcome.ts";
import { RequestMetaSchema } from "../request-meta-schema.ts";
import { createEngineCtx, createWorkflowRow, type EngineTestCtx } from "./setup.ts";

const CANARY = "PRIVATE-NOD-canary";
const MODEL = "gpt-5.6-sol";

const reportSchema = {
  type: "object",
  required: ["has_content", "items"],
  properties: {
    has_content: { type: "boolean" },
    items: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        required: ["title", "summary"],
        properties: {
          title: { type: "string", maxLength: 200 },
          summary: { type: "string", maxLength: 1200 },
        },
      },
    },
  },
};

interface Reply {
  content: string;
  finish_reason: "stop" | "length";
  completion_tokens: number;
}

let ctx: EngineTestCtx;
let configDir: string;
let server: ReturnType<typeof Bun.serve>;
let reply: Reply;

beforeAll(async () => {
  ctx = await createEngineCtx("sensitive-model-step");
  configDir = mkdtempSync(join(tmpdir(), "subkit-sensitive-model-step-"));
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const body = (await req.json()) as Record<string, unknown>;
      return Response.json({
        id: "chatcmpl-stub",
        object: "chat.completion",
        created: 1,
        model: String(body.model ?? MODEL),
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: reply.content },
            finish_reason: reply.finish_reason,
          },
        ],
        usage: {
          prompt_tokens: 600,
          completion_tokens: reply.completion_tokens,
          total_tokens: 600 + reply.completion_tokens,
        },
      });
    },
  });
  _resetConfigForTests();
  await loadConfig({
    env: { NODE_ENV: "test", DATABASE_URL: ctx.testDb.url },
    configPathOverride: join(configDir, "subkit.config.json"),
  });
  const leaves: Array<[string, unknown]> = [
    ["llm.provider", "openai"],
    ["llm.model", MODEL],
    ["llm.providers.openai.api_key", "sk-openai-stub"],
    ["llm.providers.openai.base_url", `http://127.0.0.1:${server.port}/v1`],
  ];
  for (const [leaf, value] of leaves) await setConfigKey(leaf, value, { force: true });
});

afterAll(async () => {
  server.stop(true);
  await ctx.cleanup();
  _resetConfigForTests();
  rmSync(configDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await ctx.testDb.db.delete(llmUsage).where(eq(llmUsage.tenant_id, ctx.tenantId));
});

async function runSensitiveReport(slug: string) {
  const { workflow_id } = await createWorkflowRow(ctx, {
    name: slug,
    slug,
    execution_privacy: "sensitive",
    steps: [
      {
        id: "generate_report",
        kind: "model",
        prompt: "Write the research report for ${input.topic}.",
        input: { commits: "${input.commits}" },
        output_schema: reportSchema,
      },
    ],
  });
  const result = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: { topic: CANARY, commits: [`${CANARY} commit message`] },
  });
  const [exec] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(and(eq(executions.tenant_id, ctx.tenantId), eq(executions.id, result.execution_id)));
  const rows = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(
      and(
        eq(executionSteps.tenant_id, ctx.tenantId),
        eq(executionSteps.execution_id, result.execution_id),
      ),
    );
  const audits = await ctx.testDb.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.tenant_id, ctx.tenantId));
  const usage = await ctx.testDb.db
    .select()
    .from(llmUsage)
    .where(eq(llmUsage.tenant_id, ctx.tenantId));
  if (!exec) throw new Error("execution row missing");
  const row = rows.find((candidate) => candidate.step_key === "generate_report");
  if (!row) throw new Error("model step row missing");
  const outcome = deriveExecutionOutcome(
    exec,
    rows.map((candidate) => ({ ...candidate, held: false })),
  );
  return { result, exec, row, audits, usage, outcome };
}

function expectNoPayload(value: unknown) {
  expect(JSON.stringify(value)).not.toContain(CANARY);
}

describe("a failed model step of a sensitive run says why without showing the data", () => {
  test("an answer cut at max_output_tokens reads as model_output_truncated with its token facts", async () => {
    reply = {
      content: `{"has_content":true,"items":[{"title":"${CANARY}","summary":"${CANARY} and more`,
      finish_reason: "length",
      completion_tokens: 1024,
    };
    const { result, exec, row, audits, usage, outcome } = await runSensitiveReport(
      "sensitive-model-truncated",
    );

    expect(result.status).toBe("failed");
    expect(row.error).toMatchObject({ code: "model_output_truncated" });
    expect((row.error as { message: string }).message).toContain("max_output_tokens");
    const model = {
      finish_reason: "length" as const,
      output_tokens: 1024,
      max_output_tokens: 1024,
    };
    expect(row.request_meta).toEqual({ driver: "sensitive", model });
    expect(RequestMetaSchema.safeParse(row.request_meta).success).toBe(true);
    expect(exec.failure).toMatchObject({
      step_id: "generate_report",
      error_code: "model_output_truncated",
    });
    expect(outcome.failed_step).toEqual({ step_key: "generate_report", kind: "model" });
    expect(outcome.error_code).toBe("model_output_truncated");
    expect(outcome.model).toEqual(model);
    expect(
      usage.some((entry) => entry.result === "error" && entry.completion_tokens === 1024),
    ).toBe(true);

    for (const value of [
      result,
      exec.failure,
      row.error,
      row.request_meta,
      serializeStep(row),
      outcome,
      audits,
      usage.map((entry) => entry.error),
    ])
      expectNoPayload(value);
  });

  test("an answer that breaks the output_schema names the schema paths, never the values", async () => {
    reply = {
      content: JSON.stringify({
        has_content: true,
        items: [{ title: `${CANARY} `.repeat(20), summary: CANARY }],
      }),
      finish_reason: "stop",
      completion_tokens: 300,
    };
    const { row, exec, audits, outcome } = await runSensitiveReport("sensitive-model-invalid");

    expect(row.error).toMatchObject({ code: "model_output_invalid" });
    expect(row.request_meta).toEqual({
      driver: "sensitive",
      model: { schema_violations: [{ path: "/items/0/title", keyword: "maxLength" }] },
    });
    expect(outcome.error_code).toBe("model_output_invalid");
    expect(outcome.cause_class).toBe("model_output_mismatch");
    expect(outcome.model?.schema_violations).toEqual([
      { path: "/items/0/title", keyword: "maxLength" },
    ]);
    for (const value of [exec.failure, row.error, row.request_meta, outcome, audits])
      expectNoPayload(value);
  });

  test("an answer that is not JSON at all reads as model_output_invalid with its finish reason", async () => {
    reply = { content: `Here is ${CANARY} as prose`, finish_reason: "stop", completion_tokens: 12 };
    const { row, exec, outcome } = await runSensitiveReport("sensitive-model-unreadable");

    expect(row.error).toMatchObject({ code: "model_output_invalid" });
    expect(row.request_meta).toEqual({
      driver: "sensitive",
      model: { finish_reason: "stop", max_output_tokens: 1024 },
    });
    expect(outcome.model).toEqual({ finish_reason: "stop", max_output_tokens: 1024 });
    for (const value of [exec.failure, row.error, row.request_meta, outcome])
      expectNoPayload(value);
  });
});
