import { describe, expect, test } from "bun:test";
import { isLocalModelServer } from "../../llm/runtime/connection-transport.ts";
import {
  CONVERSE_CHUNK_TIMEOUT_MS,
  CONVERSE_FIRST_CHUNK_TIMEOUT_MS,
  CONVERSE_LOCAL_CHUNK_TIMEOUT_MS,
  converseChunkTimeoutMs,
} from "./attempt.ts";

const CONNECTION = "00000000-0000-4000-8000-000000000001";

describe("the chunk budget of a converse stream", () => {
  test("hosted providers get 180 s, local model servers 30 min, next to the 120 s first-chunk budget", () => {
    expect(CONVERSE_FIRST_CHUNK_TIMEOUT_MS).toBe(120_000);
    expect(CONVERSE_CHUNK_TIMEOUT_MS).toBe(180_000);
    expect(CONVERSE_LOCAL_CHUNK_TIMEOUT_MS).toBe(1_800_000);
    expect(
      converseChunkTimeoutMs({ connectionId: CONNECTION, localServer: false, overrides: {} }),
    ).toBe(180_000);
    expect(
      converseChunkTimeoutMs({ connectionId: undefined, localServer: true, overrides: {} }),
    ).toBe(1_800_000);
  });

  test("an AI connection's own budget wins over the default", () => {
    expect(
      converseChunkTimeoutMs({
        connectionId: CONNECTION,
        localServer: true,
        overrides: { [CONNECTION]: 600_000 },
      }),
    ).toBe(600_000);
    expect(
      converseChunkTimeoutMs({
        connectionId: undefined,
        localServer: false,
        overrides: { [CONNECTION]: 600_000 },
      }),
    ).toBe(180_000);
  });

  test("a model server is local when it is Ollama or runs on a local or private address", () => {
    expect(isLocalModelServer("ollama", "https://models.example.com")).toBe(true);
    expect(isLocalModelServer("openai_compatible", "http://localhost:1234/v1")).toBe(true);
    expect(isLocalModelServer("openai_compatible", "http://192.168.1.20:8080/v1")).toBe(true);
    expect(isLocalModelServer(null, "http://host.docker.internal:11434/v1")).toBe(true);
    expect(isLocalModelServer("openai_compatible", "https://api.example.com/v1")).toBe(false);
    expect(isLocalModelServer("anthropic", null)).toBe(false);
    expect(isLocalModelServer(null, "not a url")).toBe(false);
  });
});
