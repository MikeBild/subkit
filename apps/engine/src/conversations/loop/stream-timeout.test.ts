import { describe, expect, test } from "bun:test";
import { stepCountIs, streamText, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { describeTurnFailure, timeoutPhaseOf } from "../turn-failure.ts";

type LanguageModelV4StreamPart =
  Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer P>
    ? P
    : never;

function silentModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: "silent",
    provider: "mock",
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream({
        start(controller) {
          if (abortSignal?.aborted) {
            controller.error(abortSignal.reason);
            return;
          }
          abortSignal?.addEventListener("abort", () => controller.error(abortSignal.reason), {
            once: true,
          });
        },
      }),
    }),
  });
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)); // allow-wall-clock: these tests prove the SDK's real inter-chunk timer

function pacedModel(parts: LanguageModelV4StreamPart[], gapMs: number): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: "paced",
    provider: "mock",
    doStream: async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        async start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          for (const part of parts) {
            if (part.type.endsWith("-delta")) await sleep(gapMs);
            controller.enqueue(part);
          }
          controller.enqueue(finish("stop"));
          controller.close();
        },
      }),
    }),
  });
}

function finish(unified: "stop" | "tool-calls"): LanguageModelV4StreamPart {
  return {
    type: "finish",
    finishReason: { unified, raw: undefined },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    },
  };
}

function stallingModel(): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    modelId: "stalling",
    provider: "mock",
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "text-start", id: "t" });
          controller.enqueue({ type: "text-delta", id: "t", delta: "Here is the" });
          abortSignal?.addEventListener("abort", () => controller.error(abortSignal.reason), {
            once: true,
          });
        },
      }),
    }),
  });
}

async function drain(result: { textStream: AsyncIterable<string> }): Promise<void> {
  for await (const _chunk of result.textStream) {
  }
}

type AbortEvent = { reason?: unknown; steps: unknown[] };

describe("streamText typed timeouts — the contract the converse loop builds on", () => {
  test("firstChunkMs aborts a provider that never answers; onAbort carries the labelled reason and finishReason rejects", async () => {
    const aborts: AbortEvent[] = [];
    const errors: unknown[] = [];
    const result = streamText({
      model: silentModel(),
      prompt: "hi",
      timeout: { firstChunkMs: 20 },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
      onError: ({ error }) => {
        errors.push(error);
      },
    });
    await drain(result);
    expect(errors).toEqual([]);
    expect(aborts).toHaveLength(1);
    const reason = aborts[0]?.reason;
    expect(reason).toBeInstanceOf(DOMException);
    expect(timeoutPhaseOf(reason)).toBe("first_chunk");
    expect(describeTurnFailure(reason)).toMatchObject({
      code: "llm_timeout",
      message: "Timed out after 1 s",
      timeout: { phase: "first_chunk", timeout_ms: 20 },
    });
    await expect(result.finishReason).rejects.toMatchObject({ name: "TimeoutError" });
  });

  test("totalMs aborts with the platform's own timeout reason, which is the total phase", async () => {
    const aborts: AbortEvent[] = [];
    const result = streamText({
      model: silentModel(),
      prompt: "hi",
      timeout: { totalMs: 20 },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
    });
    await drain(result);
    expect(aborts).toHaveLength(1);
    expect(timeoutPhaseOf(aborts[0]?.reason)).toBe("total");
  });

  test("a caller's own abort is no timeout: the stream ends, the result rejects with the caller's reason and onAbort reports it as such", async () => {
    const aborts: AbortEvent[] = [];
    const errors: unknown[] = [];
    const ctrl = new AbortController();
    const result = streamText({
      model: silentModel(),
      prompt: "hi",
      abortSignal: ctrl.signal,
      timeout: { firstChunkMs: 5_000 },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
      onError: ({ error }) => {
        errors.push(error);
      },
    });
    const draining = drain(result);
    ctrl.abort("conversation_cancelled");
    await draining;
    const thrown = await Promise.resolve(result.finishReason).catch((err: unknown) => err);
    expect(aborts.map((event) => event.reason)).toEqual(["conversation_cancelled"]);
    expect(timeoutPhaseOf(aborts[0]?.reason)).toBeNull();
    expect(errors).toEqual([]);
    expect(thrown).toBe("conversation_cancelled");
    expect(timeoutPhaseOf(thrown)).toBeNull();
  });

  test("chunkMs aborts a stream that sent its first chunk and then went silent, with the chunk phase and budget", async () => {
    const aborts: AbortEvent[] = [];
    const result = streamText({
      model: stallingModel(),
      prompt: "hi",
      timeout: { firstChunkMs: 5_000, chunkMs: 50 },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
    });
    await drain(result);
    expect(aborts).toHaveLength(1);
    const reason = aborts[0]?.reason;
    expect(timeoutPhaseOf(reason)).toBe("chunk");
    expect(describeTurnFailure(reason)).toMatchObject({
      code: "llm_timeout",
      timeout: { phase: "chunk", timeout_ms: 50 },
    });
  });

  test("an owner who cancels during a silence wins: no chunk timeout is reported", async () => {
    const aborts: AbortEvent[] = [];
    const ctrl = new AbortController();
    const result = streamText({
      model: stallingModel(),
      prompt: "hi",
      abortSignal: ctrl.signal,
      timeout: { firstChunkMs: 5_000, chunkMs: 5_000 },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
    });
    const draining = drain(result);
    ctrl.abort("conversation_cancelled");
    await draining;
    expect(aborts.map((event) => event.reason)).toEqual(["conversation_cancelled"]);
    expect(timeoutPhaseOf(aborts[0]?.reason)).toBeNull();
  });

  test("every text, reasoning and tool-call delta restarts the chunk budget, so a slow but steady stream finishes", async () => {
    const chunkMs = 400;
    const parts: LanguageModelV4StreamPart[] = [
      { type: "reasoning-start", id: "r" },
      { type: "reasoning-delta", id: "r", delta: "thinking" },
      { type: "reasoning-end", id: "r" },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: "one " },
      { type: "text-delta", id: "t", delta: "two " },
      { type: "text-end", id: "t" },
      { type: "tool-input-start", id: "c", toolName: "note" },
      { type: "tool-input-delta", id: "c", delta: '{"a":' },
      { type: "tool-input-delta", id: "c", delta: '"b"}' },
    ];
    const gapMs = chunkMs - 250;
    const deltas = parts.filter((part) => part.type.endsWith("-delta")).length;
    expect(deltas).toBe(5);
    expect(deltas * gapMs).toBeGreaterThan(chunkMs);
    const aborts: AbortEvent[] = [];
    const result = streamText({
      model: pacedModel(parts, gapMs),
      prompt: "hi",
      timeout: { firstChunkMs: 5_000, chunkMs },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
    });
    await drain(result);
    expect(await result.finishReason).toBe("stop");
    expect(aborts).toEqual([]);
  });

  test("a tool that runs longer than the chunk budget does not count as silence", async () => {
    let call = 0;
    const model = new MockLanguageModelV4({
      modelId: "tooling",
      provider: "mock",
      doStream: async () => {
        call += 1;
        const parts: LanguageModelV4StreamPart[] =
          call === 1
            ? [
                { type: "stream-start", warnings: [] },
                { type: "tool-call", toolCallId: "c1", toolName: "slow", input: "{}" },
                finish("tool-calls"),
              ]
            : [
                { type: "stream-start", warnings: [] },
                { type: "text-start", id: "t" },
                { type: "text-delta", id: "t", delta: "done" },
                { type: "text-end", id: "t" },
                finish("stop"),
              ];
        return {
          stream: new ReadableStream<LanguageModelV4StreamPart>({
            start(controller) {
              for (const part of parts) controller.enqueue(part);
              controller.close();
            },
          }),
        };
      },
    });
    const aborts: AbortEvent[] = [];
    const result = streamText({
      model,
      prompt: "hi",
      tools: {
        slow: tool({
          inputSchema: z.object({}),
          execute: async () => {
            await sleep(200);
            return "ok";
          },
        }),
      },
      stopWhen: stepCountIs(2),
      timeout: { firstChunkMs: 5_000, chunkMs: 50 },
      onAbort: (event) => {
        aborts.push(event as AbortEvent);
      },
    });
    await drain(result);
    expect(aborts).toEqual([]);
    expect(await result.text).toBe("done");
  });
});
