import { describe, expect, test } from "bun:test";
import { CATALOGS } from "@/lib/i18n";

// R7: no raw engine text inside a sentence. A {reason}, {code} or {error}
// placeholder pastes the engine's wording into the copy; give a human sentence
// with a next step instead and show the raw value under "Technische Angaben".
const RAW_PLACEHOLDER = /\{(reason|code|error)\}/;

// Keys that still embed a raw value. Each one is a debt to pay down, not a
// pattern to copy; remove the key here once its copy is fixed.
const ALLOWED = new Set<string>([
  // Files outside this change (Settings, access, apps, decisions, notifications).
  "access.revokeFailed",
  "people.refusal.engine",
  "signIn.failed.reason",
  "apps.save.failed",
  "decisions.gate.refused",
  "notifications.resumeFailed",
  "settings.saveRejected",
  // Diagnosis: the chat prompt quotes the code on purpose, and the refusal
  // sentence wraps an already translated reason.
  "remedy.failurePrompt",
  "refusal.reason.sentence",
  // The reason is always a translated label; machine labels are filtered out.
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
