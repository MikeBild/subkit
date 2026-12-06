import { describe, expect, test } from "bun:test";
import { reviewCheckLabel } from "@/features/workflows/model/review-check-label";
import { translate } from "@/lib/i18n";

const de = (check: string) =>
  reviewCheckLabel(check, (key, values) => translate("de", key, values));
const en = (check: string) =>
  reviewCheckLabel(check, (key, values) => translate("en", key, values));

describe("reviewCheckLabel turns technical review lines into readable ones", () => {
  test.each([
    ["list_issues · GET", "Schritt „List issues“ liest Daten", "Step “List issues” reads data"],
    [
      "file-invoice · POST",
      "Schritt „File invoice“ schreibt Daten",
      "Step “File invoice” writes data",
    ],
    ["summarize · transform", "Schritt „Summarize“", "Step “Summarize”"],
    ["review:preview_passed", "Probe-Run erfolgreich", "Trial run succeeded"],
    [
      "review:schema_checked",
      "Aufbau geprüft, ohne echten Abruf",
      "Structure checked without a live call",
    ],
    ["review:preview_unavailable", "Noch kein Probe-Run", "No trial run yet"],
  ])("%s", (check, german, english) => {
    expect(de(check)).toBe(german);
    expect(en(check)).toBe(english);
  });

  test("never shows a raw technical key", () => {
    for (const check of ["list_issues · GET", "review:preview_passed"]) {
      expect(de(check)).not.toMatch(/_|review:|GET/);
      expect(en(check)).not.toMatch(/_|review:|GET/);
    }
  });
});
