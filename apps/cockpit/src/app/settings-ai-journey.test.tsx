import { expect } from "bun:test";
import { journeys, mount } from "./journey-fixtures";
import { ALL_PERMISSIONS } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const OLLAMA = "33333333-3333-4333-8333-333333333333";

isolated(
  "Settings › AI & models lists the provider, its models and opens the saved provider",
  async () => {
    const app = await mount("/settings?area=ai", {
      permissions: ALL_PERMISSIONS,
      routes: {
        "GET /v1/settings/ai/setup": () => ({
          connections: [
            {
              id: OLLAMA,
              name: "Ollama",
              kind: "ollama",
              label: "Ollama",
              has_key: false,
              status: "ok",
            },
          ],
          models: [
            {
              connection_id: OLLAMA,
              model: "qwen2.5:0.5b",
              name: "Qwen2.5 0.5b",
              recommended: false,
              economical: false,
              capable: false,
              price: null,
              typical_reply_cost: null,
            },
          ],
          selection: {
            primary: { connection_id: OLLAMA, model: "qwen2.5:0.5b" },
            fallback: null,
            role_overrides: [],
          },
          budget: null,
          next_step: "ready",
        }),
        "GET /v1/settings/ai/connections": () => ({
          items: [
            {
              id: OLLAMA,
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
    expect(app.find("ai-setup-providers")).not.toBeNull();
    expect(app.find("ai-setup-primary")?.textContent).toContain("Qwen2.5 0.5b");
    expect(app.find("settings-ai-provider")).toBeNull();

    await app.click(`ai-setup-replace-${OLLAMA}`);
    expect((app.find("ai-provider-base-url") as HTMLInputElement).value).toBe(
      "http://localhost:11434",
    );
    expect(app.find("ai-provider-model")).toBeNull();
    expect(app.missingKeys()).toEqual([]);
  },
);
