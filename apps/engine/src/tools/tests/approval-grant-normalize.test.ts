import { describe, expect, test } from "bun:test";
import { normalizeApprovalGrant } from "../approval-portal.ts";

const TOKEN = "skag_Ab3-_xYz0123456789abcdefGHIJ-";

describe("normalizeApprovalGrant", () => {
  test("keeps a clean base64url token unchanged, including a trailing dash", () => {
    expect(normalizeApprovalGrant(TOKEN)).toBe(TOKEN);
  });

  test("strips punctuation a paste carries after the token", () => {
    for (const suffix of [")", "]", ".", ",", ">", '"', "'", "”", "»", ").", "]>", " ", "\n"]) {
      expect(normalizeApprovalGrant(`${TOKEN}${suffix}`)).toBe(TOKEN);
    }
  });

  test("trims surrounding whitespace", () => {
    expect(normalizeApprovalGrant(`  ${TOKEN}  `)).toBe(TOKEN);
  });

  test("leaves an empty or punctuation-only value empty", () => {
    expect(normalizeApprovalGrant("")).toBe("");
    expect(normalizeApprovalGrant(").")).toBe("");
  });
});
