import { describe, expect, test } from "bun:test";
import type { AiProviderSetupValue } from "@/features/ai-access";
import {
  existingConnectionFor,
  existingConnectionInitial,
  existingConnectionInitials,
  nextConnectionName,
} from "./ai-connection-setup";

const openAi = {
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4.1-mini",
  apiKey: "",
  presetId: "openai",
  label: "OpenAI",
} satisfies AiProviderSetupValue;

describe("AI connection setup", () => {
  test("updates the matching provider connection instead of making a numbered copy", () => {
    expect(
      existingConnectionFor(openAi, [{ id: "connection-1", name: "openai", kind: "openai" }]),
    ).toEqual({ id: "connection-1", name: "openai", kind: "openai" });
  });

  test("keeps connections of another protocol separate", () => {
    expect(
      existingConnectionFor(openAi, [
        { id: "connection-1", name: "OpenAI", kind: "anthropic_compatible" },
      ]),
    ).toBeUndefined();
  });

  test("prefills an existing provider connection without asking for a model id", () => {
    const initials = existingConnectionInitials([
      {
        id: "connection-1",
        name: "OpenAI",
        kind: "openai",
        base_url: "https://gateway.example.test/v1",
        has_key: true,
        last_test_result: { model: "chat-model" },
      },
    ]);
    expect(initials).toMatchObject({
      openai: {
        presetId: "openai",
        baseUrl: "https://gateway.example.test/v1",
        hasSavedKey: true,
      },
    });
    expect(initials.openai?.model).toBeUndefined();
  });

  test("does not select an ambiguous or differently named connection for editing", () => {
    expect(
      existingConnectionInitials([
        {
          id: "connection-1",
          name: "OpenAI",
          kind: "openai",
          base_url: null,
          has_key: true,
          last_test_result: null,
        },
        {
          id: "connection-2",
          name: "OpenAI",
          kind: "openai",
          base_url: null,
          has_key: true,
          last_test_result: null,
        },
        {
          id: "connection-3",
          name: "OpenAI 2",
          kind: "openai",
          base_url: null,
          has_key: true,
          last_test_result: null,
        },
      ]),
    ).not.toHaveProperty("openai");
  });

  test("keeps a custom connection name and ID when editing an existing gateway", () => {
    expect(
      existingConnectionInitial({
        id: "connection-1",
        name: "Team gateway",
        kind: "openai_compatible",
        base_url: "https://gateway.example.test/v1",
        has_key: true,
        last_test_result: { model: "chat-model" },
      }),
    ).toMatchObject({
      presetId: "other-openai",
      label: "Team gateway",
      connectionId: "connection-1",
    });
  });

  test("numbers a new connection only when there is no matching provider connection", () => {
    expect(nextConnectionName(openAi, [{ name: "OpenAI" }])).toBe("OpenAI 2");
  });
});
