import { describe, expect, test } from "bun:test";
import { webSearchCapabilityGaps } from "./web-search-capability.ts";

const step = (id: string, connection: string) => ({
  id,
  kind: "web_search",
  query: "q",
  output_schema: { type: "array" },
  connection,
});

describe("webSearchCapabilityGaps", () => {
  test("no web_search step means no gap", () => {
    expect(webSearchCapabilityGaps({ steps: [{ id: "a", kind: "transform" }] }, [])).toEqual([]);
  });

  test("a workspace without any capable AI connection gets one offer to connect a model", () => {
    const gaps = webSearchCapabilityGaps({ steps: [step("search", "openai")] }, [
      { id: "1", name: "Local", kind: "ollama" },
    ]);
    expect(gaps).toEqual([
      {
        step_id: "search",
        code: "web_search_capability_missing",
        connection: "openai",
        message: expect.stringContaining("no OpenAI or Anthropic AI connection"),
        offer: expect.stringContaining("Settings › AI"),
      },
    ]);
  });

  test("a named connection that exists but cannot search names it and suggests the capable one", () => {
    const gaps = webSearchCapabilityGaps({ steps: [step("search", "Local")] }, [
      { id: "1", name: "Local", kind: "ollama" },
      { id: "2", name: "Claude", kind: "anthropic" },
    ]);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ code: "web_search_capability_missing", connection: "Local" });
    expect(gaps[0]?.message).toContain('"Local" (ollama) cannot search the web');
    expect(gaps[0]?.offer).toContain('"Claude"');
  });

  test("a missing name with a capable connection present suggests using that one", () => {
    const gaps = webSearchCapabilityGaps({ steps: [step("search", "openai")] }, [
      { id: "2", name: "Claude", kind: "anthropic" },
    ]);
    expect(gaps[0]).toMatchObject({ code: "web_search_connection_missing", connection: "openai" });
    expect(gaps[0]?.offer).toContain('"Claude"');
  });

  test("a capable connection found by name (any case) or id is not a gap", () => {
    const connections = [{ id: "c-1", name: "OpenAI Research", kind: "openai" }];
    expect(
      webSearchCapabilityGaps(
        { steps: [step("a", "openai research"), step("b", "c-1")] },
        connections,
      ),
    ).toEqual([]);
  });

  test("bug #1701: a named connection that cannot search, with no capable one, offers to connect a model", () => {
    const gaps = webSearchCapabilityGaps({ steps: [step("search", "local")] }, [
      { id: "1", name: "Local", kind: "ollama" },
    ]);
    expect(gaps).toEqual([
      {
        step_id: "search",
        code: "web_search_capability_missing",
        connection: "local",
        message:
          'The AI connection "Local" (ollama) cannot search the web, so the web_search step "search" cannot run.',
        offer:
          "Offer to connect an OpenAI or Anthropic model under Settings › AI, then name it in the step's connection.",
      },
    ]);
  });
});
