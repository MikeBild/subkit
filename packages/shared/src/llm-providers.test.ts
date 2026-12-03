import { describe, expect, test } from "bun:test";
import {
  AI_PROVIDER_PRESETS,
  AiProviderPresetSchema,
  aiConnectionPreset,
  LOCAL_AI_MODEL_PORTS,
  WORKSPACE_AI_PRESETS,
  WORKSPACE_AI_PROVIDERS,
} from "./llm-providers.ts";

describe("AI provider presets", () => {
  test("publishes unique IDs and valid server and help addresses", () => {
    const ids = new Set<string>();
    for (const entry of AI_PROVIDER_PRESETS) {
      expect(AiProviderPresetSchema.safeParse(entry).success, entry.id).toBe(true);
      expect(ids.has(entry.id), entry.id).toBe(false);
      ids.add(entry.id);
      if (!entry.defaultBaseUrl) continue;
      const url = new URL(entry.defaultBaseUrl);
      expect([url.username, url.password, url.search, url.hash]).toEqual(["", "", "", ""]);
      if (entry.group === "local") expect(url.hostname).toBe("localhost");
      else expect(url.protocol).toBe("https:");
    }
  });

  test("uses native workspace defaults and probes shared local ports only once", () => {
    for (const id of WORKSPACE_AI_PROVIDERS) {
      const preset = WORKSPACE_AI_PRESETS[id];
      expect(preset.kind).toBe(id);
      expect(AI_PROVIDER_PRESETS.find((item) => item.id === id)).toBe(preset);
    }
    expect(AI_PROVIDER_PRESETS.filter((item) => item.group === "local")).toHaveLength(6);
    expect(LOCAL_AI_MODEL_PORTS).toEqual([11434, 1234, 8000, 8080, 1337]);
  });
});

describe("aiConnectionPreset", () => {
  test("a gateway chosen by preset is recognized on any address", () => {
    expect(
      aiConnectionPreset("openai_compatible", "http://10.0.0.5:4000/v1", "litellm")?.group,
    ).toBe("gateway");
    expect(aiConnectionPreset("openai_compatible", "http://gw.internal/v1", "bifrost")?.label).toBe(
      "Bifrost",
    );
  });

  test("without a preset only a known address matches, and a preset of another kind is ignored", () => {
    expect(aiConnectionPreset("openai_compatible", "http://10.0.0.5:4000/v1")).toBeUndefined();
    expect(aiConnectionPreset("anthropic", null, "litellm")?.id).toBe("anthropic");
    expect(aiConnectionPreset("openai_compatible", "https://openrouter.ai/api/v1")?.id).toBe(
      "openrouter",
    );
  });
});
