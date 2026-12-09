import { expect, test } from "bun:test";
import { failureRemedyHref } from "./failure-remedy-links";
import { absolute, peopleHref, settingsHref } from "./links";

const facts = (code: string) => ({
  status: 409,
  code,
  causeClass: null,
  workflowId: null,
  connectorId: null,
});

test("a missing or refused AI access opens the AI settings, not the people page (F060)", () => {
  for (const code of [
    "ai_access_missing",
    "llm_key_required",
    "llm_key_rejected",
    "llm_access_not_stored",
    "llm_provider_quota_exhausted",
    "llm_spend_limit_reached",
  ]) {
    expect(failureRemedyHref("admin", facts(code), "")).toBe(
      absolute(settingsHref(null, { area: "ai" })),
    );
  }
});

test("a missing permission still opens the people page", () => {
  expect(failureRemedyHref("admin", facts("forbidden"), "")).toBe(absolute(peopleHref()));
});
