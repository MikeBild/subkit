import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { workflowReviewDe as de, workflowReviewEn as en } from "@/lib/i18n/workflow-review";
import { FINAL_RUN_LINK_LINES, finalRunGrant } from "./final-run-link";

describe("final-run link page", () => {
  test("reads the grant from the link", () => {
    expect(finalRunGrant("?grant=skag_abc")).toBe("skag_abc");
    expect(finalRunGrant("?other=1")).toBe("");
  });

  test("every refusal has its own line in both languages", () => {
    const keys = Object.values(FINAL_RUN_LINK_LINES);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      expect(en[key].length).toBeGreaterThan(0);
      expect(de[key].length).toBeGreaterThan(0);
      expect(de[key]).not.toMatch(/\bSie\b|\bIhr\b/u);
    }
  });

  test("the Cockpit route exists and renders the existing final-run card", () => {
    const router = readFileSync(new URL("../app/router.tsx", import.meta.url), "utf8");
    const page = readFileSync(new URL("./final-run-link.tsx", import.meta.url), "utf8");
    expect(router).toContain('path: "/final-run"');
    expect(router).toContain("component: FinalRunLinkPage");
    expect(page).toContain("<FinalRunCard");
    expect(page).toContain('"/v1/final-run-links/resolve"');
  });
});
