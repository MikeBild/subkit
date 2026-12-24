import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { workflowReviewDe as de, workflowReviewEn as en } from "@/lib/i18n/workflow-review";
import { FINAL_RUN_LINK_LINES, finalRunGrant, finalRunLinkTitleKey } from "./final-run-link";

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

  test("bug #1699: the title follows what the main click does, in both languages", () => {
    const turnOn = finalRunLinkTitleKey("turn_on");
    const run = finalRunLinkTitleKey("run");
    expect(en[turnOn]).toBe("Save and turn on in production?");
    expect(en[run]).toBe("Save, turn on in production and run once?");
    const runVerb = de["finalRun.runNow"].split(" ").at(-1) ?? "";
    const turnOnProd = de["finalRun.turnOnProd"].toLowerCase();
    expect(runVerb.length).toBeGreaterThan(0);
    for (const text of [de[turnOn], de[run]]) expect(text.toLowerCase()).toContain(turnOnProd);
    expect(de[run]).toContain(runVerb);
    expect(de[turnOn]).not.toContain(runVerb);
    expect(en[turnOn]).not.toMatch(/\brun\b/u);
    expect(finalRunLinkTitleKey(null)).toBe(turnOn);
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
