import { describe, expect, test } from "bun:test";
import { AUDIT_KINDS } from "@shared/audit-kind.ts";
import { auditKindFacet } from "./kind-facets.ts";

describe("audit kind facet", () => {
  test("folds counts per action and result into kinds", () => {
    expect(
      auditKindFacet([
        { action: "execution.completed", result: "success", count: 4 },
        { action: "execution.completed", result: "error", count: 1 },
        { action: "approval.granted", result: "success", count: 2 },
        { action: "workflow.updated", result: "success", count: 3 },
        { action: "connector.created", result: "success", count: 1 },
        { action: "vault.revealed", result: "success", count: 5 },
      ]),
    ).toEqual({ all: 16, approval: 2, run: 4, change: 3, created: 1, error: 1, access: 5 });
  });

  test("an empty set counts zero for every kind", () => {
    const facet = auditKindFacet([]);
    expect(Object.keys(facet).sort()).toEqual(["all", ...AUDIT_KINDS].sort());
    expect(Object.values(facet).every((value) => value === 0)).toBe(true);
  });
});
