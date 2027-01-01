import { describe, expect, test } from "bun:test";
import { CATALOGS } from "@/lib/i18n";

const RAW_PLACEHOLDER = /\{(reason|code|error)\}/;

const ALLOWED = new Set<string>([
  "people.refusal.engine",
  "signIn.failed.reason",
  "apps.save.failed",
  "decisions.gate.refused",
  "settings.saveRejected",
  "remedy.failurePrompt",
  "refusal.reason.sentence",
  "tasks.history.withReason",
]);

describe("raw reasons in copy (R7)", () => {
  for (const locale of ["de", "en"] as const)
    test(`${locale}: only allow-listed keys embed {reason}, {code} or {error}`, () => {
      const offenders = Object.entries(CATALOGS[locale])
        .filter(([key, text]) => RAW_PLACEHOLDER.test(text) && !ALLOWED.has(key))
        .map(([key, text]) => `${key}: ${text}`);
      expect(offenders).toEqual([]);
    });
});

describe("bug #1789: a refused revoke or resume names the next step", () => {
  const NEXT_STEP = {
    de: "Lade die Seite neu und versuche es erneut.",
    en: "Reload the page and try again.",
  };
  for (const locale of ["de", "en"] as const)
    for (const key of ["access.revokeFailed", "notifications.resumeFailed"] as const)
      test(`${locale}: ${key}`, () => {
        expect(CATALOGS[locale][key]).toEndWith(NEXT_STEP[locale]);
      });
});
