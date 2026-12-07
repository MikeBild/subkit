import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { llmUsage, tenants } from "../../db/schema/index.ts";
import { getMockProvider, resetMockProvider } from "../../llm/mock-provider.ts";
import { logger } from "../../logging/index.ts";
import {
  getMetrics,
  METRIC_NAMES,
  resetMetricsRegistryForTests,
} from "../../observability/metrics.ts";
import {
  _setConverseChunkTimeoutMsForTests,
  _setConverseFirstChunkTimeoutMsForTests,
} from "../loop/index.ts";
import { describeTurnFailure, LlmTimeoutError, turnFailureFramePayload } from "../turn-failure.ts";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
  createConversationWithTurn,
} from "./setup.ts";

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("llm_timeout");
});

afterAll(async () => {
  _setConverseFirstChunkTimeoutMsForTests(null);
  _setConverseChunkTimeoutMsForTests(null);
  await ctx.cleanup();
});

async function turnError(initial_message: string): Promise<unknown> {
  try {
    await createConversationWithTurn(
      {
        tenant_id: ctx.tenant_id,
        actor_id: ctx.user_id,
        connector_id: ctx.connector_id,
        initial_message,
      },
      ctx.testDb.db,
    );
  } catch (err) {
    return err;
  }
  return undefined;
}

async function useModels(primary: string, fallback: string): Promise<void> {
  await ctx.testDb.db
    .update(tenants)
    .set({ llm_primary: primary, llm_fallback: fallback })
    .where(eq(tenants.id, ctx.tenant_id));
}

function timeoutSamples() {
  return getMetrics()
    .snapshot()
    .find((s) => s.name === METRIC_NAMES.LLM_STEP_TIMEOUT_TOTAL)?.samples;
}

describe("conversations/loop — a provider that goes silent after its first chunk", () => {
  test("the turn ends as llm_timeout with the chunk phase and the chunk budget, counts once and tries no fallback", async () => {
    resetMockProvider();
    resetMetricsRegistryForTests();
    await useModels("stall-primary", "stall-fallback");
    getMockProvider().setFailure("stall-primary", "stream_stalls_after_first_chunk");
    _setConverseChunkTimeoutMsForTests(300);
    const warnings: Record<string, unknown>[] = [];
    const warn = spyOn(logger, "warn").mockImplementation(((entry: Record<string, unknown>) => {
      warnings.push(entry);
    }) as typeof logger.warn);

    let caught: unknown;
    try {
      caught = await turnError("hello");
    } finally {
      warn.mockRestore();
      _setConverseChunkTimeoutMsForTests(null);
    }

    expect(caught).toBeInstanceOf(LlmTimeoutError);
    const failure = describeTurnFailure(caught);
    expect(failure).toMatchObject({
      code: "llm_timeout",
      message: "The model stopped responding for 1 s",
      timeout: { phase: "chunk", timeout_ms: 300 },
    });
    expect(turnFailureFramePayload(failure)).toEqual({
      code: "llm_timeout",
      message: "The model stopped responding for 1 s",
      details: { phase: "chunk", timeout_ms: 300 },
    });
    expect(timeoutSamples()).toEqual([
      { name: METRIC_NAMES.LLM_STEP_TIMEOUT_TOTAL, labels: { phase: "chunk" }, value: 1 },
    ]);
    const logged = warnings.find((entry) => entry.action === "converse.timeout");
    expect(logged).toMatchObject({
      phase: "chunk",
      timeout_ms: 300,
      provider: expect.any(String),
      model: "stall-primary",
      elapsed_ms: expect.any(Number),
    });

    const fallbackAttempts = await ctx.testDb.db
      .select()
      .from(llmUsage)
      .where(and(eq(llmUsage.tenant_id, ctx.tenant_id), eq(llmUsage.model, "stall-fallback")));
    expect(fallbackAttempts).toHaveLength(0);
  });

  test("a creation request that stalls ends the turn and never starts the creation continuation", async () => {
    resetMockProvider();
    resetMetricsRegistryForTests();
    await useModels("stall-create-primary", "stall-create-fallback");
    getMockProvider().setFailure("stall-create-primary", "stream_stalls_after_first_chunk");
    _setConverseChunkTimeoutMsForTests(300);
    const infos: Record<string, unknown>[] = [];
    const info = spyOn(logger, "info").mockImplementation(((entry: Record<string, unknown>) => {
      infos.push(entry);
    }) as typeof logger.info);

    let caught: unknown;
    try {
      caught = await turnError("create an agent that summarizes my open issues every Monday");
    } finally {
      info.mockRestore();
      _setConverseChunkTimeoutMsForTests(null);
    }

    expect(caught).toBeInstanceOf(LlmTimeoutError);
    expect(describeTurnFailure(caught).timeout).toEqual({ phase: "chunk", timeout_ms: 300 });
    expect(infos.some((entry) => entry.action === "loop.creation_request_continued")).toBe(false);
    expect(getMockProvider().calls.filter((call) => call.flow === "converse")).toHaveLength(0);
  });

  test("a slow but steady stream that takes longer than the chunk budget in total is not stopped", async () => {
    resetMockProvider();
    resetMetricsRegistryForTests();
    await useModels("trickle-primary", "trickle-fallback");
    const chunkMs = 500;
    const gapMs = chunkMs - 300;
    expect(5 * gapMs).toBeGreaterThan(chunkMs);
    getMockProvider().setTrickle("trickle-primary", gapMs);
    _setConverseChunkTimeoutMsForTests(chunkMs);

    let outcome: Awaited<ReturnType<typeof createConversationWithTurn>>;
    try {
      outcome = await createConversationWithTurn(
        {
          tenant_id: ctx.tenant_id,
          actor_id: ctx.user_id,
          connector_id: ctx.connector_id,
          initial_message: "hello",
        },
        ctx.testDb.db,
      );
    } finally {
      _setConverseChunkTimeoutMsForTests(null);
    }

    const text = outcome.result.events
      .flatMap((event) => (event.type === "text_delta" ? [event.text] : []))
      .join("");
    expect(text).toContain("One event at a time.");
    expect(timeoutSamples() ?? []).toEqual([]);
  });
});

describe("conversations/loop — a provider that never sends its first chunk", () => {
  test("the turn ends as llm_timeout with the first-chunk phase, counts once and tries no fallback", async () => {
    resetMockProvider();
    resetMetricsRegistryForTests();
    await ctx.testDb.db
      .update(tenants)
      .set({ llm_primary: "silent-primary", llm_fallback: "silent-fallback" })
      .where(eq(tenants.id, ctx.tenant_id));
    getMockProvider().setFailure("silent-primary", "stream_never_answers");
    _setConverseFirstChunkTimeoutMsForTests(200);

    let caught: unknown;
    try {
      await createConversationWithTurn(
        {
          tenant_id: ctx.tenant_id,
          actor_id: ctx.user_id,
          connector_id: ctx.connector_id,
          initial_message: "hello",
        },
        ctx.testDb.db,
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(LlmTimeoutError);
    const failure = describeTurnFailure(caught);
    expect(failure).toMatchObject({
      code: "llm_timeout",
      message: "Timed out after 1 s",
      timeout: { phase: "first_chunk", timeout_ms: 200 },
    });
    expect(turnFailureFramePayload(failure)).toEqual({
      code: "llm_timeout",
      message: "Timed out after 1 s",
      details: { phase: "first_chunk", timeout_ms: 200 },
    });

    const timeouts = getMetrics()
      .snapshot()
      .find((s) => s.name === METRIC_NAMES.LLM_STEP_TIMEOUT_TOTAL);
    expect(timeouts?.samples).toEqual([
      { name: METRIC_NAMES.LLM_STEP_TIMEOUT_TOTAL, labels: { phase: "first_chunk" }, value: 1 },
    ]);

    const primaryErrors = await ctx.testDb.db
      .select()
      .from(llmUsage)
      .where(
        and(
          eq(llmUsage.tenant_id, ctx.tenant_id),
          eq(llmUsage.model, "silent-primary"),
          eq(llmUsage.result, "error"),
        ),
      );
    expect(primaryErrors).toHaveLength(1);
    const fallbackAttempts = await ctx.testDb.db
      .select()
      .from(llmUsage)
      .where(and(eq(llmUsage.tenant_id, ctx.tenant_id), eq(llmUsage.model, "silent-fallback")));
    expect(fallbackAttempts).toHaveLength(0);
  });

  test("a provider that accepts the request but never answers it ends as llm_timeout with the response budget and counts once", async () => {
    resetMockProvider();
    resetMetricsRegistryForTests();
    await ctx.testDb.db
      .update(tenants)
      .set({ llm_primary: "mute-primary", llm_fallback: "mute-fallback" })
      .where(eq(tenants.id, ctx.tenant_id));
    getMockProvider().setFailure("mute-primary", "response_never_arrives");

    let caught: unknown;
    try {
      await createConversationWithTurn(
        {
          tenant_id: ctx.tenant_id,
          actor_id: ctx.user_id,
          connector_id: ctx.connector_id,
          initial_message: "hello",
        },
        ctx.testDb.db,
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(LlmTimeoutError);
    expect(describeTurnFailure(caught)).toMatchObject({
      code: "llm_timeout",
      message: "Timed out after 120 s",
      timeout: { phase: "first_chunk", timeout_ms: 120_000 },
    });

    const timeouts = getMetrics()
      .snapshot()
      .find((s) => s.name === METRIC_NAMES.LLM_STEP_TIMEOUT_TOTAL);
    expect(timeouts?.samples).toEqual([
      { name: METRIC_NAMES.LLM_STEP_TIMEOUT_TOTAL, labels: { phase: "first_chunk" }, value: 1 },
    ]);

    const fallbackAttempts = await ctx.testDb.db
      .select()
      .from(llmUsage)
      .where(and(eq(llmUsage.tenant_id, ctx.tenant_id), eq(llmUsage.model, "mute-fallback")));
    expect(fallbackAttempts).toHaveLength(0);
  });
});
