import { describe, expect, test } from "bun:test";
import { auditStepLabels } from "./audit-steps";

describe("audit step labels", () => {
  test("names each step by its workflow label and keeps the raw id", () => {
    expect(
      auditStepLabels(
        ["fetch", "match", "send"],
        [
          { label: "Montags 07:00" },
          { id: "fetch", label: "PayPal" },
          { id: "match", label: "" },
          { id: "send", label: "Gmail" },
        ],
      ),
    ).toEqual([
      { key: "fetch", label: "PayPal" },
      { key: "match", label: "match" },
      { key: "send", label: "Gmail" },
    ]);
  });

  test("without a workflow every step keeps its id", () => {
    expect(auditStepLabels(["a"], [])).toEqual([{ key: "a", label: "a" }]);
  });
});
