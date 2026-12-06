import { describe, expect, test } from "bun:test";
import { reviewCheckLabel } from "@/features/workflows/model/review-check-label";
import { type TranslationKey, translate } from "@/lib/i18n";

const de = (check: string) =>
  reviewCheckLabel(check, (key, values) => translate("de", key, values));
const en = (check: string) =>
  reviewCheckLabel(check, (key, values) => translate("en", key, values));

describe("reviewCheckLabel turns technical review lines into readable ones", () => {
  test.each<[string, TranslationKey, Record<string, string> | undefined, string]>([
    [
      "list_issues · GET",
      "reviewWorkflow.check.stepReads",
      { name: "List issues" },
      "Step “List issues” reads data",
    ],
    [
      "file-invoice · POST",
      "reviewWorkflow.check.stepWrites",
      { name: "File invoice" },
      "Step “File invoice” writes data",
    ],
    [
      "summarize · transform",
      "reviewWorkflow.check.step",
      { name: "Summarize" },
      "Step “Summarize”",
    ],
    [
      "review:preview_passed",
      "reviewWorkflow.check.previewPassed",
      undefined,
      "Trial run succeeded",
    ],
    [
      "review:schema_checked",
      "reviewWorkflow.check.schemaChecked",
      undefined,
      "Structure checked without a live call",
    ],
    [
      "review:preview_unavailable",
      "reviewWorkflow.check.previewUnavailable",
      undefined,
      "No trial run yet",
    ],
  ])("%s", (check, key, values, english) => {
    expect(de(check)).toBe(translate("de", key, values));
    expect(de(check)).not.toBe(english);
    expect(en(check)).toBe(english);
  });

  test("never shows a raw technical key", () => {
    for (const check of ["list_issues · GET", "review:preview_passed"]) {
      expect(de(check)).not.toMatch(/_|review:|GET/);
      expect(en(check)).not.toMatch(/_|review:|GET/);
    }
  });
});
