import { expect, test } from "bun:test";
import { embeddingsAvailable, embedTexts } from "../local-provider.ts";
import { embedQuery } from "../vector-rerank.ts";
import { localQueryReady, warmupLocalEmbeddings } from "../worker-client.ts";

test("the real embedding worker returns normalized aligned vectors while the main loop runs", async () => {
  expect(await localQueryReady()).toBe(false);
  const warming = warmupLocalEmbeddings();
  expect(await embedQuery("first chat turn during warmup")).toBeNull();
  await warming;
  expect(await localQueryReady()).toBe(true);
  expect(await embeddingsAvailable()).toBe(true);
  for (const query of [
    "What is the quokkaberry gate code?",
    "Which gate has the quokkaberry code?",
    "Where is the quokkaberry terminus?",
  ]) {
    const started = performance.now();
    expect(await embedQuery(query)).toHaveLength(384);
    expect(performance.now() - started).toBeLessThan(750);
  }
  const text = "A customer needs a receipt for the paid invoice. ".repeat(100);
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  try {
    const result = await embedTexts([text, "Hallo Welt", text]);
    expect(result).toHaveLength(3);
    expect(result[0]).toHaveLength(384);
    expect(result[1]).toHaveLength(384);
    expect(result[0]).toEqual(result[2]);
    for (const vector of result) {
      expect(vector.every(Number.isFinite)).toBe(true);
      expect(Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))).toBeCloseTo(1, 4);
    }
    expect(ticks).toBeGreaterThan(1);
  } finally {
    clearInterval(timer);
  }
}, 120_000);
