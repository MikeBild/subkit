import { describe, expect, test } from "bun:test";
import { humanizeCategory } from "@/features/workflows/model/workflow-category";

describe("humanizeCategory", () => {
  const cases: Array<[string, string]> = [
    ["mission-control", "Mission Control"],
    ["radar", "Radar"],
    ["mikebild-dev", "Mikebild Dev"],
    ["company_reporting", "Company Reporting"],
    ["ai", "AI"],
    ["qa", "QA"],
    ["subkit", "SubKit"],
    ["subkit-support-admin", "SubKit Support Admin"],
    ["m314-2", "M314-2"],
    ["crm-sync", "CRM Sync"],
    ["Finance", "Finance"],
    ["sales-and-controlling", "Sales and Controlling"],
    ["vertrieb-mit-partnern", "Vertrieb mit Partnern"],
    ["and-or-reports", "And or Reports"],
    ["other", "Ohne Block"],
    ["", "Ohne Block"],
  ];
  for (const [slug, expected] of cases)
    test(`${JSON.stringify(slug)} reads "${expected}"`, () => {
      expect(humanizeCategory(slug, "Ohne Block")).toBe(expected);
    });

  test("keeps a hyphen only in front of a number", () => {
    expect(humanizeCategory("release-2-hotfix", "Ohne Block")).toBe("Release-2 Hotfix");
    expect(humanizeCategory("workshop_2", "Ohne Block")).toBe("Workshop 2");
    for (const [slug] of cases.filter(([slug]) => !/-\d/.test(slug)))
      expect(humanizeCategory(slug, "Ohne Block")).not.toContain("-");
  });
});
