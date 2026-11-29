import { describe, expect, test } from "bun:test";
import { nextConnectionName } from "./ai-connection-setup";

const selected = {
  provider: "openai_compatible",
  baseUrl: "https://gateway.example.test/v1",
  model: "model-a",
  apiKey: "key",
  presetId: "other-openai",
  label: "Model server or gateway",
};

describe("AI connection names", () => {
  test("uses the provider label for the first connection", () => {
    expect(nextConnectionName(selected, [])).toBe("Model server or gateway");
  });

  test("finds the first available stable suffix across repeated names", () => {
    const existing = [
      { name: "Model server or gateway" },
      { name: "model server or gateway 2" },
      { name: "Model server or gateway 4" },
    ];
    expect(nextConnectionName(selected, existing)).toBe("Model server or gateway 3");
  });

  test("does not confuse similar provider names with a numbered duplicate", () => {
    expect(nextConnectionName(selected, [{ name: "Model server or gateway Test" }])).toBe(
      "Model server or gateway",
    );
  });
});
