import { describe, expect, test } from "bun:test";
import { FLOW_ITEM_MIN, flowArrow, flowColumns } from "@ui/lib/flow-layout";

describe("flowColumns", () => {
  test("stays vertical until the container is measured", () => {
    expect(flowColumns(null, 8, "large")).toBe(1);
    expect(flowColumns(0, 8, "compact")).toBe(1);
  });

  test("a phone-wide container gets one column for large nodes", () => {
    expect(flowColumns(358, 12, "large")).toBe(1);
  });

  test("columns grow with the width and never exceed the step count", () => {
    const tablet = flowColumns(736, 12, "large");
    const desktop = flowColumns(1408, 12, "large");
    expect(tablet).toBeGreaterThan(1);
    expect(desktop).toBeGreaterThan(tablet);
    expect(flowColumns(4000, 3, "compact")).toBe(3);
  });

  test("every column leaves room for the minimum node width", () => {
    for (const width of [320, 390, 768, 1024, 1440]) {
      for (const density of ["compact", "large"] as const) {
        const columns = flowColumns(width, 12, density);
        expect(columns * (FLOW_ITEM_MIN[density] + 28) - 8).toBeLessThanOrEqual(
          Math.max(width, FLOW_ITEM_MIN[density] + 28),
        );
      }
    }
  });

  test("a wrapped flow balances its rows instead of leaving one node alone", () => {
    const slot = FLOW_ITEM_MIN.large + 28;
    expect(flowColumns(slot * 3, 4, "large")).toBe(2);
    expect(flowColumns(slot * 4, 5, "large")).toBe(3);
    expect(flowColumns(slot * 4, 4, "large")).toBe(4);
  });

  test("maxColumns caps the row", () => {
    expect(flowColumns(4000, 12, "compact", 4)).toBe(4);
  });
});

describe("flowArrow", () => {
  test("vertical flows point down and end without an arrow", () => {
    expect([0, 1, 2].map((index) => flowArrow(index, 3, 1))).toEqual(["down", "down", "end"]);
  });

  test("a wrapped row turns at its end", () => {
    expect([0, 1, 2, 3, 4].map((index) => flowArrow(index, 5, 3))).toEqual([
      "next",
      "next",
      "turn",
      "next",
      "end",
    ]);
  });
});
