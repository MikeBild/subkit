import { AssertionError } from "node:assert";
import { expect, test } from "bun:test";

const checks = await import(
  new URL("../exploratory/cockpit-skills-inventory-b/cases.mjs", import.meta.url).href
);
const inventory = [
  { title: "Amber inventory notes", category: "field-notes" },
  { title: "Blue inventory notes", category: "dispatch" },
  { title: "Blue\ncontinued", category: "dispatch" },
];
const all = ["Amber inventory notes", "Blue inventory notes", "Blue\ncontinued"];
const selected = ["Blue inventory notes", "Blue\ncontinued"];

test("bug #1429: category inventory compares complete titles and derives category membership", () => {
  expect(() =>
    checks.assertCategoryInventory(
      { initial: [...all].reverse(), selected, restored: all },
      inventory,
      "dispatch",
    ),
  ).not.toThrow(AssertionError);
  expect(() =>
    checks.assertCategoryInventory(
      { initial: all, selected: ["Amber inventory notes"], restored: all },
      inventory,
      "field-notes",
    ),
  ).not.toThrow(AssertionError);
});

for (const state of ["initial", "selected", "restored"] as const) {
  for (const defect of ["empty", "extra", "missing", "duplicate", "truncated"] as const) {
    test(`bug #1429: rejects ${defect} titles in ${state}`, () => {
      const actual = { initial: all, selected, restored: all };
      const titles = actual[state];
      actual[state] =
        defect === "empty"
          ? []
          : defect === "extra"
            ? [...titles, "Unexpected record"]
            : defect === "missing"
              ? titles.slice(1)
              : defect === "duplicate"
                ? [...titles, titles[0]]
                : titles.map((title) => title.split("\n")[0]);
      expect(() => checks.assertCategoryInventory(actual, inventory, "dispatch")).toThrow(
        AssertionError,
      );
    });
  }
}
