import { describe, expect, test } from "bun:test";
import { type ChatModel, chatModelSelection } from "./chat-models";

const astra: ChatModel = {
  model: "gpt-6.2-astra",
  name: "GPT-6.2 Astra",
  provider: "openai",
  checked: null,
};
const opus: ChatModel = {
  model: "claude-opus-5-5",
  name: "Claude Opus 5.5",
  provider: "anthropic",
  checked: true,
};

describe("chat model selection", () => {
  test("offers the chat route's models with display names, the first as standard", () => {
    const selection = chatModelSelection([astra, opus], null);
    expect(selection.pickable).toBe(true);
    expect(selection.current).toMatchObject({
      model: "gpt-6.2-astra",
      name: "GPT-6.2 Astra",
      standard: true,
    });
    expect(selection.choices.map((choice) => [choice.name, choice.unchecked])).toEqual([
      ["GPT-6.2 Astra", true],
      ["Claude Opus 5.5", false],
    ]);
  });

  test("shows the conversation's own model when the route serves it", () => {
    expect(chatModelSelection([astra, opus], "claude-opus-5-5").current?.name).toBe(
      "Claude Opus 5.5",
    );
  });

  test("falls back to the route's first model when the stored one is no longer served", () => {
    expect(chatModelSelection([astra, opus], "gpt-5.6-sol").current?.model).toBe("gpt-6.2-astra");
  });

  test("a model whose check failed is listed but leaves nothing to choose", () => {
    const selection = chatModelSelection([opus, { ...astra, checked: false }], null);
    expect(selection.choices[1]?.failed).toBe(true);
    expect(selection.pickable).toBe(false);
  });

  test("without a chat route the stored model is shown readable, never as a raw id", () => {
    const selection = chatModelSelection(undefined, "gpt-6.2-astra");
    expect(selection).toMatchObject({ pickable: false, current: { name: "GPT-6.2 Astra" } });
    expect(chatModelSelection([], null).current).toBeNull();
  });
});
