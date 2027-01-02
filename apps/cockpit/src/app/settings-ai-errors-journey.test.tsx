import { expect } from "bun:test";
import type { Locale } from "@/lib/i18n";
import { type Journey, journeys, json, mount } from "./journey-fixtures";
import { ALL_PERMISSIONS } from "./workspace-journey-fixtures";

const isolated = journeys(import.meta.path);

const PRIMARY = "33333333-3333-4333-8333-333333333333";
const SPARE = "44444444-4444-4444-8444-444444444444";
const ENGINE_TEXT = "Raw engine text";

const refusal = (status: number, code: string, details?: Record<string, unknown>) => () =>
  json({ code, message: ENGINE_TEXT, ...(details ? { details } : {}) }, status);

const provider = (id: string, name: string) => ({
  id,
  name,
  kind: "openai_compatible",
  has_key: true,
});

const saved = (id: string, name: string) => ({
  ...provider(id, name),
  base_url: "https://gateway.example.test/v1",
  policy_refusal: null,
  last_test_at: null,
  last_test_result: null,
  created_at: "2026-11-23T10:00:00.000Z",
  updated_at: "2026-11-23T10:00:00.000Z",
});

async function open(locale: Locale) {
  const engine = {
    connections: [saved(PRIMARY, "Main gateway"), saved(SPARE, "Spare gateway")],
    answer: refusal(500, "unset"),
  };
  const app = await mount("/settings?area=ai", {
    locale,
    permissions: ALL_PERMISSIONS,
    routes: {
      "GET /v1/settings/ai/setup": () => ({
        connections: [
          { ...provider(PRIMARY, "Main gateway"), label: "Main gateway", status: "ok" },
          { ...provider(SPARE, "Spare gateway"), label: "Spare gateway", status: "ok" },
        ],
        models: [],
        selection: {
          primary: { connection_id: PRIMARY, model: "team-model" },
          fallback: null,
          role_overrides: [],
        },
        budget: null,
        next_step: "ready",
      }),
      "GET /v1/settings/ai/connections": () => ({ items: engine.connections }),
      "POST /v1/settings/ai/connections": () => engine.answer(),
      [`PATCH /v1/settings/ai/connections/${SPARE}`]: () => engine.answer(),
      [`DELETE /v1/settings/ai/connections/${SPARE}`]: () => engine.answer(),
    },
  });
  return { app, engine };
}

function alertIn(app: Journey, testId: string): string {
  return app.find(testId)?.querySelector('[role="alert"]')?.textContent ?? "";
}

function expectNoEngineText(app: Journey) {
  expect(app.text()).not.toContain(ENGINE_TEXT);
  expect(app.text()).not.toContain("Request failed");
  expect(app.missingKeys()).toEqual([]);
}

const WORDS = {
  en: {
    deleted:
      "This provider has been deleted in the meantime. Reload the page and add it again if you still need it.",
    inUse: "This provider is still in use. Choose another one under “Model” and “Advanced” first.",
    notRemoved: "Could not save. Try again.",
    enterModel:
      "The server did not return a list of its models. Enter the model ID and save again.",
    notSaved: "The provider could not be saved. Check the connection details and try again.",
  },
  de: {
    deleted:
      "Dieser Anbieter wurde inzwischen gelöscht. Lade die Seite neu und füge ihn neu hinzu, falls du ihn noch brauchst.",
    inUse:
      "Dieser Anbieter wird noch verwendet. Wähle zuerst unter „Modell“ und „Erweitert“ einen anderen.",
    notRemoved: "Speichern hat nicht geklappt. Versuch es noch einmal.",
    enterModel:
      "Der Server hat keine Liste seiner Modelle geliefert. Gib die Modell-ID ein und speichere erneut.",
    notSaved:
      "Der Anbieter konnte nicht gespeichert werden. Prüfe die Verbindungsdaten und versuche es erneut.",
  },
} as const;

for (const locale of ["de", "en"] as const) {
  const words = WORDS[locale];

  isolated(
    `bug #1789 (${locale}): removing a provider names the failure without engine text`,
    async () => {
      const { app, engine } = await open(locale);
      for (const [answer, sentence] of [
        [refusal(404, "not_found"), words.deleted],
        [refusal(409, "ai_connection_in_use"), words.inUse],
        [refusal(409, "brand_new_code"), words.notRemoved],
        [() => json(null, 502), words.notRemoved],
      ] as const) {
        engine.answer = answer;
        await app.click(`ai-setup-remove-open-${SPARE}`);
        await app.click(`ai-setup-remove-${SPARE}-confirm`);
        expect(app.find(`ai-setup-remove-${SPARE}`)).toBeNull();
        expect(alertIn(app, `ai-setup-provider-${SPARE}`)).toBe(sentence);
        expectNoEngineText(app);
      }
    },
  );

  isolated(
    `bug #1789 (${locale}): replacing a key names the failure without engine text`,
    async () => {
      const { app, engine } = await open(locale);
      const form = "settings-ai-connection-setup";
      await app.click(`ai-setup-replace-${SPARE}`);
      for (const [answer, sentence] of [
        [refusal(404, "not_found"), words.deleted],
        [refusal(409, "brand_new_code"), words.notSaved],
        [() => json(null, 502), words.notSaved],
      ] as const) {
        engine.answer = answer;
        await app.click("ai-provider-submit");
        expect(alertIn(app, form)).toBe(sentence);
        expectNoEngineText(app);
      }

      engine.connections = [saved(PRIMARY, "Main gateway")];
      engine.answer = refusal(422, "ai_connection_model_selection_required", {
        models: [],
        manual_model: true,
      });
      await app.click("ai-provider-submit");
      expect(app.seen).toContain("POST /v1/settings/ai/connections");
      expect(alertIn(app, form)).toBe(words.enterModel);
      expect(app.find("ai-provider-model")).not.toBeNull();
      expectNoEngineText(app);
    },
  );
}
