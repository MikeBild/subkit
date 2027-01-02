import { describe, expect, test } from "bun:test";
import { ApiError } from "@/api/client";
import { translate } from "@/lib/i18n";
import { connectionRemoveRefusal, connectionSaveRefusal } from "./ai-connection-refusal";

const refused = (status: number, code: string) =>
  new ApiError(status, { code, message: "Raw engine text" }, null);

const manual = new ApiError(
  422,
  {
    code: "ai_connection_model_selection_required",
    message: "Raw engine text",
    details: { models: [], manual_model: true },
  },
  null,
);

const KNOWN_SAVE = [
  refused(404, "not_found"),
  refused(409, "ai_connection_name_taken"),
  refused(409, "ai_connection_workspace_credential"),
  refused(422, "ai_connection_key_required"),
  refused(422, "ai_connection_key_unverified"),
  refused(422, "ai_connection_model_selection_required"),
  manual,
  refused(422, "ai_connection_tls_required"),
  refused(422, "ai_connection_url_refused"),
  refused(422, "ai_connection_url_required"),
];
const KNOWN_REMOVE = [refused(404, "not_found"), refused(409, "ai_connection_in_use")];

const UNKNOWN = [
  new ApiError(502, null, null),
  refused(409, "conflict"),
  refused(409, "brand_new_code"),
  refused(400, "toString"),
  new ApiError(422, { message: "Raw engine text" }, null),
  new TypeError("Failed to fetch"),
];

describe("bug #1789: refused changes to an AI provider", () => {
  test("every known refusal has a sentence of its own", () => {
    const save = KNOWN_SAVE.map(connectionSaveRefusal);
    expect(new Set(save).size).toBe(KNOWN_SAVE.length);
    expect(save).not.toContain("settings.aiConnectionSaveFailed");
    const remove = KNOWN_REMOVE.map(connectionRemoveRefusal);
    expect(new Set(remove).size).toBe(KNOWN_REMOVE.length);
    expect(remove).not.toContain("aiSetup.model.saveFailed");
  });

  test("an unknown error uses the existing save texts", () => {
    for (const error of UNKNOWN) {
      expect(connectionSaveRefusal(error)).toBe("settings.aiConnectionSaveFailed");
      expect(connectionRemoveRefusal(error)).toBe("aiSetup.model.saveFailed");
    }
  });

  test("every text says what happened and, in a further sentence, what to do next", () => {
    const keys = [
      ...[...KNOWN_SAVE, ...UNKNOWN].map(connectionSaveRefusal),
      ...[...KNOWN_REMOVE, ...UNKNOWN].map(connectionRemoveRefusal),
    ];
    for (const locale of ["de", "en"] as const)
      for (const key of keys) {
        expect(translate(locale, key)).toMatch(/^[^.]+\. .+\.$/);
        expect(translate(locale, key)).not.toContain("Raw engine text");
      }
  });
});
