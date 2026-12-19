import { expect, test } from "bun:test";
import { AssertionError } from "node:assert";

type Row = { id: string | null; title: string | null };
type Observed = Record<string, Row[] | null>;
const checks = await import(
  new URL("../exploratory/cockpit-skills-inventory-b/cases.mjs", import.meta.url).href
);
const amber = { id: "amber-id", title: "Amber inventory notes" };
const blue = { id: "blue-id", title: "Blue inventory notes" };
const inventory = [
  { ...amber, status: "active" },
  { ...blue, status: "draft" },
];
const expected = checks.expectedStatusGroups(inventory);

test("QA-14470: expected groups come from the independently read status", () => {
  expect(expected).toEqual({ Active: [amber], Draft: [blue] });
  expect(
    checks.expectedStatusGroups([
      { ...amber, status: "draft" },
      { ...blue, status: "draft" },
    ]),
  ).toEqual({ Draft: [amber, blue] });
  expect(() => checks.expectedStatusGroups([{ ...amber, status: "archived" }])).toThrow(
    AssertionError,
  );
});

test("QA-14470: the correct pair of groups passes", () => {
  const observed: Observed = { Active: [amber], Draft: [blue] };
  expect(checks.statusGroupMismatch(observed, expected)).toBeNull();
  expect(() => checks.assertStatusGroups(observed, expected)).not.toThrow();
});

for (const [name, observed, message] of [
  [
    "swapped groups",
    { Active: [blue], Draft: [amber] },
    'Skill amber-id "Amber inventory notes" is missing from group Active (observed in Draft)',
  ],
  [
    "Amber misplaced under Draft while its name is present elsewhere",
    { Active: [], Draft: [blue, amber] },
    'Skill amber-id "Amber inventory notes" is missing from group Active (observed in Draft)',
  ],
  [
    "Blue omitted",
    { Active: [amber], Draft: [] },
    'Skill blue-id "Blue inventory notes" is missing from group Draft',
  ],
  [
    "Blue also listed under Active",
    { Active: [amber, blue], Draft: [blue] },
    'Unexpected Skill blue-id "Blue inventory notes" in group Active (expected in group Draft)',
  ],
  [
    "missing Active region",
    { Active: null, Draft: [amber, blue] },
    'Expected group Active is missing; Skill amber-id "Amber inventory notes" was not found in it',
  ],
  [
    "missing Draft region",
    { Active: [amber] },
    'Expected group Draft is missing; Skill blue-id "Blue inventory notes" was not found in it',
  ],
  [
    "duplicate row",
    { Active: [amber, amber], Draft: [blue] },
    'Skill amber-id "Amber inventory notes" appears 2 times in group Active',
  ],
  [
    "same name with another ID",
    { Active: [{ id: "other-id", title: amber.title }], Draft: [blue] },
    'Skill amber-id "Amber inventory notes" is missing from group Active',
  ],
  [
    "same ID with another name",
    { Active: [{ id: amber.id, title: "Amber" }], Draft: [blue] },
    'Skill amber-id "Amber inventory notes" is shown in group Active as "Amber"',
  ],
  [
    "row without a name link",
    { Active: [amber, { id: null, title: null }], Draft: [blue] },
    "Unexpected row without one Skill name link in group Active",
  ],
  [
    "unknown extra Skill",
    { Active: [amber], Draft: [blue, { id: "extra-id", title: "Extra" }] },
    'Unexpected Skill extra-id "Extra" in group Draft',
  ],
] as [string, Observed, string][]) {
  test(`QA-14470: ${name} fails and names the group and Skill`, () => {
    expect(checks.statusGroupMismatch(observed, expected)).toBe(message);
    expect(() => checks.assertStatusGroups(observed, expected)).toThrow(AssertionError);
    expect(() => checks.assertStatusGroups(observed, expected)).toThrow(message);
  });
}
