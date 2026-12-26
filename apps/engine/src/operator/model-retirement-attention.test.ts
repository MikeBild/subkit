import { describe, expect, test } from "bun:test";
import { modelRetirement } from "../llm/model-retirements.ts";
import {
  retiringModelCandidate,
  retiringModels,
  settingsModelUses,
} from "./model-retirement-attention.ts";

const use = (provider: string, model: string, base_url: string | null = null) => ({
  provider,
  model,
  base_url,
});

describe("models a provider shuts down", () => {
  test("each retiring model is named once, the earliest shutdown first", () => {
    const found = retiringModels([
      use("openai", "gpt-4.1-mini"),
      use("openai", "gpt-4.1-mini"),
      use("openai", "gpt-6-luna"),
      use("gemini", "gemini-2.5-flash"),
    ]);
    expect(found.map((entry) => entry.model)).toEqual(["gemini-2.5-flash", "gpt-4.1-mini"]);
  });

  test("a compatible server of one's own keeps its model, the vendor's own address does not", () => {
    expect(retiringModels([use("openai", "gpt-4.1", "http://127.0.0.1:4000/v1")])).toEqual([]);
    expect(retiringModels([use("gemini", "gemini-2.5-pro", "https://proxy.example/v1")])).toEqual(
      [],
    );
    expect(retiringModels([use("openai", "gpt-4.1", "https://api.openai.com/v1")])).toHaveLength(1);
  });

  test("every vendor's own address counts, as the setup form stores it", () => {
    for (const [provider, model, url] of [
      ["anthropic", "claude-sonnet-4-5", "https://api.anthropic.com/v1"],
      ["gemini", "gemini-2.5-flash", "https://generativelanguage.googleapis.com/v1beta"],
    ] as const)
      expect(retiringModels([use(provider, model, url)])).toHaveLength(1);
  });

  test("the model set for the provider counts only while no general model is chosen", () => {
    const settings = (model: string) =>
      ({
        provider: "openai",
        model,
        providers: { openai: { model: "gpt-4.1-mini" } },
      }) as unknown as Parameters<typeof settingsModelUses>[0];
    expect(settingsModelUses(settings(""), null)).toEqual([use("openai", "gpt-4.1-mini")]);
    expect(retiringModels(settingsModelUses(settings("gpt-6-luna"), null))).toEqual([]);
  });

  test("the entry keeps the shutdown date as its deadline and turns urgent once it has passed", () => {
    const retirement = modelRetirement("openai", "gpt-4.1-mini");
    if (!retirement) throw new Error("fixture model is not listed");
    const before = retiringModelCandidate("t", retirement, new Date("2027-01-13T12:00:00Z")).item;
    const after = retiringModelCandidate("t", retirement, new Date("2027-01-14T00:00:00Z")).item;
    expect(before).toMatchObject({
      id: "model-retiring:openai:gpt-4.1-mini",
      reason: "model_retiring",
      severity: "notice",
      subject: { name: "GPT-4.1 mini" },
      detail: "GPT-6 Luna",
      since: null,
      deadline: "2027-01-14T00:00:00.000Z",
    });
    expect(after.severity).toBe("urgent");
    expect(after.id).toBe(before.id);
  });
});
