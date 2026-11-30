import { expect } from "bun:test";
import { AI_PROVIDER_SETUP_COPY } from "@/lib/i18n/ai-provider-setup";
import { journeys, mount } from "./journey-fixtures";
import { ALL_PERMISSIONS } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

isolated("Settings › AI access shows one picker and opens the saved provider", async () => {
  const app = await mount("/settings?area=ai", {
    permissions: ALL_PERMISSIONS,
    routes: {
      "GET /v1/settings/ai/connections": () => ({
        items: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            name: "Ollama",
            kind: "ollama",
            base_url: "http://localhost:11434",
            has_key: false,
            policy_refusal: null,
            last_test_at: null,
            last_test_result: { model: "qwen2.5:0.5b" },
            created_at: "2026-11-23T10:00:00.000Z",
            updated_at: "2026-11-23T10:00:00.000Z",
          },
        ],
      }),
    },
  });

  app.at("/settings");
  expect(app.text().split(AI_PROVIDER_SETUP_COPY.de.choose)).toHaveLength(2);
  expect(app.text()).not.toContain("Welchen KI-Anbieter nutzt du?");
  expect(app.find("settings-ai-provider")).toBeNull();

  await app.click("ai-provider-more");
  await app.click("ai-provider-ollama");
  expect((app.find("ai-provider-base-url") as HTMLInputElement).value).toBe(
    "http://localhost:11434",
  );
  expect((app.find("ai-provider-model") as HTMLInputElement).value).toBe("qwen2.5:0.5b");
  expect(app.missingKeys()).toEqual([]);
});
