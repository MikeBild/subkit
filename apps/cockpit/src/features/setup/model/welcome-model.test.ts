import { describe, expect, test } from "bun:test";
import { translate } from "@/lib/i18n";
import {
  suggestedName,
  type WelcomeValues,
  welcomeErrors,
  welcomeFailure,
  welcomeFailureKey,
  welcomeFailurePlace,
  welcomeRequest,
  workspaceSuggestion,
} from "./welcome-model";

const FILLED: WelcomeValues = {
  name: "Mira",
  workspace: "Albrecht & Partner",
  timezone: "Europe/Berlin",
};

const template = (name: string) => translate("de", "welcome.workspaceDefault", { name });

describe("welcome prefill", () => {
  test("the name comes from the sign-in, else from the address", () => {
    expect(
      suggestedName({ email: "mira.kessler@example.com", suggested_display_name: "Mira K." }),
    ).toBe("Mira K.");
    expect(suggestedName({ email: "mira.kessler@example.com", suggested_display_name: null })).toBe(
      "Mira Kessler",
    );
    expect(suggestedName({ email: "mira@example.com", suggested_display_name: "  " })).toBe("Mira");
  });

  test("the workspace name follows the name and stays empty without one", () => {
    expect(workspaceSuggestion("Mira Kessler", template)).toBe("Arbeitsbereich von Mira");
    expect(workspaceSuggestion("  ", template)).toBe("");
    expect(workspaceSuggestion("x".repeat(200), template).length).toBe(120);
  });
});

describe("welcome validation", () => {
  test("every field is required and names what is missing", () => {
    expect(welcomeErrors({ name: " ", workspace: "", timezone: "" })).toEqual({
      name: "welcome.nameError",
      workspace: "welcome.workspaceError",
      timezone: "welcome.timezoneError",
    });
    expect(welcomeErrors(FILLED)).toEqual({});
    expect(translate("de", "welcome.ai.keyError")).not.toBe("welcome.ai.keyError");
  });

  test("the request contains only workspace details", () => {
    expect(welcomeRequest({ ...FILLED, name: " Mira " })).toEqual({
      display_name: "Mira",
      workspace_name: FILLED.workspace,
      timezone: FILLED.timezone,
    });
  });
});

describe("welcome refusals", () => {
  test("an expired registration asks for a new sign-in", () => {
    expect(welcomeFailure({ status: 401, code: "registration_pending_required" })).toBe("expired");
  });

  test("closed, limited and unavailable registration read as one sentence", () => {
    for (const refusal of [
      { status: 403, code: "registration_closed" },
      { status: 429, code: "registration_rate_limited" },
      { status: 503, code: "registration_policy_unavailable" },
    ]) {
      expect(welcomeFailure(refusal)).toBe("unavailable");
    }
    expect(translate("de", welcomeFailureKey("unavailable"))).not.toBe(
      welcomeFailureKey("unavailable"),
    );
  });

  test("a rejected key is named next to the key field", () => {
    const failure = welcomeFailure({ status: 422, code: "llm_key_rejected" });
    expect(failure).toBe("keyRejected");
    expect(welcomeFailurePlace(failure)).toBe("key");
    expect(translate("de", welcomeFailureKey(failure))).not.toBe(welcomeFailureKey(failure));
    expect(translate("en", welcomeFailureKey(failure))).toBe(
      "The provider rejected this key. Check that it is complete and still valid.",
    );
  });

  test("a key without credit says no credit or quota is left, not that the key was rejected", () => {
    const failure = welcomeFailure({ status: 422, code: "llm_provider_quota_exhausted" });
    expect(failure).toBe("quotaExhausted");
    expect(welcomeFailurePlace(failure)).toBe("key");
    expect(translate("en", welcomeFailureKey(failure))).toContain("no credit or quota left");
    expect(translate("de", welcomeFailureKey(failure))).not.toBe(welcomeFailureKey(failure));
    expect(translate("en", welcomeFailureKey(failure))).not.toContain("rejected");
  });

  test("an unreachable provider and too many attempts read as an alert above the button", () => {
    const unreachable = welcomeFailure({ status: 502, code: "llm_provider_unreachable" });
    expect(unreachable).toBe("providerUnreachable");
    expect(welcomeFailurePlace(unreachable)).toBe("alert");
    expect(translate("de", welcomeFailureKey(unreachable))).toBe(
      "Der Anbieter antwortet gerade nicht. Versuch es in einem Moment noch einmal.",
    );
    const limited = welcomeFailure({ status: 429, code: "llm_probe_rate_limited" });
    expect(limited).toBe("tooManyAttempts");
    expect(welcomeFailurePlace(limited)).toBe("alert");
    expect(translate("de", welcomeFailureKey(limited))).toBe(
      "Zu viele Versuche. Melde dich neu an und versuch es noch einmal.",
    );
  });

  test("a workspace whose key was not saved yet asks for the same submit again", () => {
    const failure = welcomeFailure({ status: 503, code: "llm_access_not_stored" });
    expect(failure).toBe("notStored");
    expect(translate("de", welcomeFailureKey(failure))).toContain("„Loslegen“");
    expect(welcomeFailure({ status: 422, code: "llm_provider_unavailable" })).toBe(
      "providerUnavailable",
    );
    expect(welcomeFailurePlace("timezone")).toBe("timezone");
  });

  test("a rejected time zone points at its field, a stale form is retried, the rest is generic", () => {
    expect(welcomeFailure({ status: 422, code: "invalid_timezone" })).toBe("timezone");
    expect(welcomeFailure({ status: 403, code: "registration_csrf_rejected" })).toBe("stale");
    expect(welcomeFailure({ status: 400, code: "bad_request" })).toBe("generic");
    expect(welcomeFailure({ status: 0, code: null })).toBe("generic");
    expect(translate("de", welcomeFailureKey("generic"))).toBe(
      "Das hat nicht geklappt. Versuch es noch einmal.",
    );
  });
});
