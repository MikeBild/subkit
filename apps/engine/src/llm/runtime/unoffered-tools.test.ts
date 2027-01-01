import { describe, expect, test } from "bun:test";
import { type LanguageModel, type ToolSet, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { answerUnoffered, withoutOffered } from "./unoffered-tools.ts";

const named = (description: string) =>
  tool({ description, inputSchema: z.object({}), execute: async () => description });
const definition = (name: string) => ({
  type: "function" as const,
  name,
  inputSchema: { type: "object" as const },
});

const recordingModel = () =>
  new MockLanguageModelV4({
    doGenerate: async () =>
      ({ content: [], finishReason: "stop", usage: {}, warnings: [] }) as never,
  });

async function namesSent(model: LanguageModel | undefined, recorder: MockLanguageModelV4) {
  if (!model || typeof model === "string") throw new Error("the model was not resolved");
  await model.doGenerate({
    prompt: [],
    tools: [definition("read"), definition("refused")],
  } as never);
  return recorder.doGenerateCalls.at(-1)?.tools?.map((entry) => entry.name);
}

describe("tools that are answered but never offered", () => {
  test("without such tools the model, the tools and the step stay the same objects", () => {
    const model = recordingModel();
    const offered: ToolSet = { read: named("read") };
    const answered = answerUnoffered(model, offered, {});
    const step = { activeTools: ["read"] };
    expect(answered.model).toBe(model);
    expect(answered.tools).toBe(offered);
    expect(answered.prepared(step)).toBe(step);
  });

  test("the model never sees them, also after a step swaps the model", async () => {
    const [first, second] = [recordingModel(), recordingModel()];
    const answered = answerUnoffered(first, {}, { refused: named("no") });
    expect(await namesSent(answered.model, first)).toEqual(["read"]);
    const swapped = answered.prepared<{ model?: LanguageModel }>({ model: second });
    expect(await namesSent(swapped.model, second)).toEqual(["read"]);
  });

  test("a narrowed step still answers them, and a tool unlocked later is callable", () => {
    const offered: ToolSet = { read: named("read") };
    const answered = answerUnoffered(recordingModel(), offered, { refused: named("no") });
    offered.unlocked = named("later");
    expect(answered.prepared({ activeTools: ["read"] })).toEqual({
      activeTools: ["read", "refused"],
    });
    expect(Object.keys(answered.tools).sort()).toEqual(["read", "refused", "unlocked"]);
    expect(Object.keys(offered)).toEqual(["read", "unlocked"]);
    expect(answered.prepared({})).toEqual({});
  });

  test("a call left without tools carries no tool choice either", () => {
    const params = { tools: [definition("refused")], toolChoice: { type: "none" as const } };
    expect(withoutOffered(params, new Set(["refused"]))).toEqual({} as never);
  });
});
