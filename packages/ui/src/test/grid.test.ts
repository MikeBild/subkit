import { describe, expect, test } from "bun:test";
import { cellText, gridRows, gridWindow, nextSort } from "@ui/lib/grid";

const rows = [
  { name: "Beta", amount: 20, paid: true },
  { name: "alpha", amount: 3, paid: false },
  { name: "Gamma", amount: null, paid: true },
  { name: "Delta 10", amount: 100, paid: false },
  { name: "Delta 9", amount: 7, paid: true, tags: ["a"] },
];
const columns = ["name", "amount", "paid", "tags"];

describe("gridRows", () => {
  test("filters on every column, case-insensitive", () => {
    expect(gridRows(rows, columns, "DELTA", null).map((row) => row.name)).toEqual([
      "Delta 10",
      "Delta 9",
    ]);
    expect(gridRows(rows, columns, '"a"', null)).toHaveLength(1);
    expect(gridRows(rows, columns, "  ", null)).toHaveLength(5);
  });

  test("sorts numbers numerically and keeps empty cells last in both directions", () => {
    const asc = gridRows(rows, columns, "", { key: "amount", direction: "ascending" });
    expect(asc.map((row) => row.amount)).toEqual([3, 7, 20, 100, null]);
    const desc = gridRows(rows, columns, "", { key: "amount", direction: "descending" });
    expect(desc.map((row) => row.amount)).toEqual([100, 20, 7, 3, null]);
  });

  test("sorts text with natural numbers and the locale", () => {
    const sorted = gridRows(rows, columns, "", { key: "name", direction: "ascending" });
    expect(sorted.map((row) => row.name)).toEqual([
      "alpha",
      "Beta",
      "Delta 9",
      "Delta 10",
      "Gamma",
    ]);
  });

  test("does not mutate the input", () => {
    const copy = [...rows];
    gridRows(rows, columns, "", { key: "name", direction: "descending" });
    expect(rows).toEqual(copy);
  });
});

describe("nextSort", () => {
  test("cycles ascending, descending, off", () => {
    const first = nextSort(null, "a");
    expect(first).toEqual({ key: "a", direction: "ascending" });
    const second = nextSort(first, "a");
    expect(second).toEqual({ key: "a", direction: "descending" });
    expect(nextSort(second, "a")).toBeNull();
    expect(nextSort(second, "b")).toEqual({ key: "b", direction: "ascending" });
  });
});

describe("gridWindow", () => {
  test("renders only the visible rows plus overscan", () => {
    const window = gridWindow(10_000, 3600, 360, 36, 4);
    expect(window.start).toBe(96);
    expect(window.end).toBe(96 + 10 + 8);
    expect(window.before).toBe(96 * 36);
    expect(window.before + (window.end - window.start) * 36 + window.after).toBe(10_000 * 36);
  });

  test("clamps at both ends", () => {
    expect(gridWindow(5, 0, 360, 36).end).toBe(5);
    expect(gridWindow(5, 0, 360, 36).after).toBe(0);
  });
});

describe("cellText", () => {
  test("stringifies nested values", () => {
    expect(cellText({ a: 1 })).toBe('{"a":1}');
    expect(cellText(null)).toBe("");
    expect(cellText(false)).toBe("false");
  });
});
