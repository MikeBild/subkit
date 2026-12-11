import { describe, expect, test } from "bun:test";
import { EngineError } from "@cli-core/errors.ts";
import type { EngineClient } from "../engine-client.ts";
import {
  chatModelLines,
  chatModelOption,
  chatModelRefusal,
  findChatModel,
  type WorkspaceChatModels,
} from "./chat-models.ts";

const choice: WorkspaceChatModels = {
  standard: "gpt-5.6-sol",
  models: [
    { model: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "openai", checked: true },
    { model: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "anthropic", checked: null },
    { model: "gpt-6.2-astra", name: "GPT-6.2 Astra", provider: "openai", checked: false },
  ],
};

function clientWith(access: unknown, calls: { count: number } = { count: 0 }): EngineClient {
  return {
    async subkitBootstrap() {
      calls.count += 1;
      return { ai_access: access };
    },
  } as unknown as EngineClient;
}

describe("chat models in the CLI", () => {
  test("lists display names, ids, check state and the standard model", () => {
    expect(chatModelLines(choice, "claude-opus-5-5")).toEqual([
      "  GPT-5.6 Sol  gpt-5.6-sol · openai · checked · standard",
      "› Claude Opus 5.5  claude-opus-5-5 · anthropic · not checked yet",
      "  GPT-6.2 Astra  gpt-6.2-astra · openai · check failed",
      "",
      "Switch with /model <name or id>. The other chat models stay fallbacks.",
    ]);
    expect(chatModelLines({ models: [], standard: "gpt-5.6-sol" }, null)[0]).toBe(
      "This workspace has one chat model: gpt-5.6-sol.",
    );
  });

  test("finds a model by id or display name, ignoring case", () => {
    expect(findChatModel(choice.models, "claude opus 5.5")?.model).toBe("claude-opus-5-5");
    expect(findChatModel(choice.models, "GPT-6.2-ASTRA")?.model).toBe("gpt-6.2-astra");
    expect(findChatModel(choice.models, "made-up")).toBeUndefined();
  });

  test("explains a refused switch and leaves other errors alone", () => {
    const refused = new EngineError(422, {
      code: "conversation_model_not_configured",
      message: "Choose one of the chat models configured under Settings → AI & models.",
    });
    expect(chatModelRefusal(refused, "made-up")).toBe(
      "made-up is not a chat model of this workspace. /model lists the choices.",
    );
    expect(chatModelRefusal(new EngineError(500, { code: "internal" }), "x")).toBeNull();
  });

  test("sends a locally preferred model only when the workspace offers it", async () => {
    const calls = { count: 0 };
    const client = clientWith(
      { model: "gpt-5.6-sol", chat_models: choice.models.map((model) => ({ ...model })) },
      calls,
    );
    expect(await chatModelOption(client, "GPT-6.2 Astra")).toEqual({ model: "gpt-6.2-astra" });
    expect(await chatModelOption(client, "stale-model")).toEqual({});
    expect(await chatModelOption(client, null)).toEqual({});
    expect(calls.count).toBe(1);
    expect(await chatModelOption(clientWith({ model: "gpt-5.6-sol" }), "gpt-5.6-sol")).toEqual({
      model: "gpt-5.6-sol",
    });
    expect(await chatModelOption(clientWith(null), "gpt-5.6-sol")).toEqual({});
  });
});
