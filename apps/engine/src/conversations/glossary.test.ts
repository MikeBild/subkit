import { describe, expect, test } from "bun:test";
import { RETIRED_ENGLISH, RETIRED_GERMAN } from "@shared/i18n/retired-terms.ts";
import { runReply } from "./core/fast-path.ts";
import { handoffSummary, type SavePreviewEvidence } from "./handoff-summary.ts";

const offenders = (catalog: Record<string, string>, patterns: readonly RegExp[]) =>
  Object.entries(catalog)
    .filter(([, value]) => patterns.some((pattern) => pattern.test(value)))
    .map(([key, value]) => `${key}: ${value}`);

describe("engine reply glossary (AC-4)", () => {
  const previews: SavePreviewEvidence[] = [
    "passed",
    "failed",
    "passed_metadata",
    "passed_schema_only",
    "skipped_by_user",
    "missing",
  ];
  for (const locale of ["de", "en"] as const) {
    const rules = locale === "de" ? RETIRED_GERMAN : RETIRED_ENGLISH;
    for (const preview of [...previews, undefined]) {
      test(`${locale} save reply ${preview ?? "absent evidence"} uses current terms`, () => {
        const reply = handoffSummary({
          locale,
          handoff: "save_confirm",
          ...(preview ? { evidence: { preview } } : {}),
        });
        expect(offenders({ [`save.${preview ?? "absent"}`]: reply }, rules)).toEqual([]);
      });
    }
    test(`${locale} held-write preview uses current terms`, () => {
      const result = runReply(
        "weekly-report",
        locale === "de" ? "Starte weekly-report" : "run weekly-report",
        { status: "succeeded", output: null, steps: [], warnings: [{ code: "writes_held" }] },
        "writes_held",
      );
      expect(result.held_preview).toBe(true);
      expect(offenders({ heldPreview: result.reply }, rules)).toEqual([]);
    });
  }
});
