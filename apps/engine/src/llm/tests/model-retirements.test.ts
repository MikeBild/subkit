import { describe, expect, test } from "bun:test";
import { contextCapFor } from "../accounting/count.ts";
import {
  CATALOG_MODEL_PROVIDERS,
  DEFAULT_MODELS,
  RECOMMENDED_MODELS,
} from "../model-catalog-view.ts";
import { MODEL_PRICE_CATALOG } from "../model-price-catalog.ts";
import { MODEL_RETIREMENTS, modelRetirement } from "../model-retirements.ts";
import { isReasoningModel } from "../runtime/ai-sdk-model.ts";
import { routeTop, routeUp } from "../runtime/step-router.ts";

describe("the models SubKit picks on its own", () => {
  test("none of them has an announced shutdown date", () => {
    for (const provider of CATALOG_MODEL_PROVIDERS) {
      for (const model of [
        RECOMMENDED_MODELS[provider],
        ...Object.values(DEFAULT_MODELS[provider]),
      ]) {
        expect({ model, retirement: modelRetirement(provider, model) }).toEqual({
          model,
          retirement: null,
        });
      }
    }
  });

  test("a failing primary model never falls back to itself", () => {
    for (const provider of CATALOG_MODEL_PROVIDERS) {
      expect(DEFAULT_MODELS[provider].fallback).not.toBe(DEFAULT_MODELS[provider].primary);
    }
  });

  test("escalating a retiring OpenAI or Gemini model leads to one that stays", () => {
    for (const provider of ["openai", "gemini"] as const) {
      const start = MODEL_RETIREMENTS.filter((r) => r.provider === provider).map((r) => r.model);
      for (const model of [...start, ...Object.values(DEFAULT_MODELS[provider])]) {
        for (const target of [routeUp(provider, model), routeTop(provider, model)]) {
          if (target !== model) expect(modelRetirement(provider, target)).toBeNull();
        }
      }
    }
  });

  test("an Azure deployment keeps its own ladder", () => {
    expect(routeUp("azure", "gpt-4o")).toBe("gpt-4.1");
    expect(routeUp("openai", "gpt-4o")).toBe("gpt-6.1-terra");
  });
});

describe("the retirement table", () => {
  test("every replacement is priced and not itself retiring", () => {
    const priced = new Set(MODEL_PRICE_CATALOG.map((entry) => entry.model));
    for (const entry of MODEL_RETIREMENTS) {
      expect(priced.has(entry.replacement)).toBe(true);
      expect(modelRetirement(entry.provider, entry.replacement)).toBeNull();
      expect(Number.isNaN(Date.parse(entry.retires_at))).toBe(false);
    }
  });

  test("a dated snapshot is recognized, another provider's namesake is not", () => {
    expect(modelRetirement("openai", "gpt-4.1-mini-2025-04-14")).toMatchObject({
      retires_at: "2027-01-14T00:00:00.000Z",
      replacement: "gpt-6-luna",
    });
    expect(modelRetirement("azure", "gpt-4.1-mini")).toBeNull();
  });
});

describe("the GPT-6 family", () => {
  test("gets the context of a reasoning model and accepts a reasoning effort", () => {
    for (const model of ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol"]) {
      expect(contextCapFor(model)).toBe(360_000);
      expect(isReasoningModel(model)).toBe(true);
    }
    expect(isReasoningModel("gpt-4.1")).toBe(false);
  });
});
