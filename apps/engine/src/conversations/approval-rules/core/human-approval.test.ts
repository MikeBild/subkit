import { describe, expect, test } from "bun:test";
import { decideHumanApproval, effectsWithin } from "./human-approval.ts";

const read = { step_id: "a", effect: "read", connector_id: "c1", target: "https://api.test/x" };
const write = { step_id: "b", effect: "write", connector_id: "c2", target: "https://api.test/y" };

describe("decideHumanApproval", () => {
  test("a new creation asks once at the final run", () => {
    expect(decideHumanApproval({ effects: [read], rule: null, confirmed: [] })).toEqual({
      required: true,
      reason: "none",
    });
  });

  test("a matching workspace rule confirms instead of the person", () => {
    expect(
      decideHumanApproval({ effects: [read, write], rule: { rule_id: "r1" }, confirmed: [] }),
    ).toEqual({ required: false, reason: "rule", rule_id: "r1" });
  });

  test("a version within the confirmed effects needs nothing further", () => {
    expect(
      decideHumanApproval({
        effects: [{ ...read, step_id: "renamed" }],
        rule: null,
        confirmed: [{ authority_id: "a1", effects: [read, write] }],
      }),
    ).toEqual({ required: false, reason: "confirmed", authority_id: "a1" });
  });

  test("a version whose effects grow beyond the confirmed ones asks again", () => {
    expect(
      decideHumanApproval({
        effects: [read, write],
        rule: null,
        confirmed: [{ authority_id: "a1", effects: [read] }],
      }),
    ).toEqual({ required: true, reason: "none" });
  });

  test("effects compare without step ids", () => {
    expect(effectsWithin([{ ...write, step_id: "z" }], [write])).toBe(true);
    expect(effectsWithin([{ ...write, target: "https://other.test" }], [write])).toBe(false);
  });
});
