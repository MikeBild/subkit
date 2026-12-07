import { describe, expect, test } from "bun:test";
import { decideHumanApproval, declaredEffectsOf, effectsWithin } from "./human-approval.ts";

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

  test("a read-only creation still asks once", () => {
    expect(decideHumanApproval({ effects: [read], rule: null, confirmed: [] }).required).toBe(true);
  });

  test("no declared effects fall within any confirmed boundary", () => {
    expect(
      decideHumanApproval({
        effects: [],
        rule: null,
        confirmed: [{ authority_id: "a2", effects: [] }],
      }),
    ).toEqual({ required: false, reason: "confirmed", authority_id: "a2" });
  });

  test("the first covering boundary wins", () => {
    expect(
      decideHumanApproval({
        effects: [write],
        rule: null,
        confirmed: [
          { authority_id: "a1", effects: [read] },
          { authority_id: "a2", effects: [write] },
        ],
      }).authority_id,
    ).toBe("a2");
  });
});

describe("effectsWithin", () => {
  test("key order, tenant ids and undefined fields do not matter", () => {
    expect(
      effectsWithin(
        [{ target: "t", effect: "read", tenant_id: "x", extra: undefined }],
        [{ effect: "read", target: "t" }],
      ),
    ).toBe(true);
  });

  test("nested values compare by content", () => {
    const nested = { effect: "write", scope: { fields: ["b", "a"], limit: null } };
    expect(
      effectsWithin([nested], [{ ...nested, scope: { limit: null, fields: ["b", "a"] } }]),
    ).toBe(true);
    expect(
      effectsWithin([nested], [{ ...nested, scope: { fields: ["a", "b"], limit: null } }]),
    ).toBe(false);
  });

  test("an undefined list entry reads as null", () => {
    expect(effectsWithin([{ values: [undefined] }], [{ values: [null] }])).toBe(true);
  });
});

describe("declaredEffectsOf", () => {
  test("reads the object entries of the manifest effects", () => {
    expect(declaredEffectsOf({ effects: [read, null, "x", [write], write] })).toEqual([
      read,
      write,
    ]);
  });

  test("returns null without an effects list", () => {
    expect(declaredEffectsOf(null)).toBeNull();
    expect(declaredEffectsOf({})).toBeNull();
    expect(declaredEffectsOf({ effects: "none" })).toBeNull();
  });
});
