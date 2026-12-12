import { describe, expect, test } from "bun:test";
import { asksToRun } from "./final-run-open.ts";

describe("the Cockpit retry after a declined final card", () => {
  const germanRetry = `F${String.fromCodePoint(0xfc)}hre ihn jetzt aus.`;
  for (const phrase of [germanRetry, "Run it now."])
    test(`"${phrase}" counts as a run request, so the final card opens again`, () => {
      expect(asksToRun(phrase)).toBe(true);
    });

  test("the old English retry prompt never counted as one", () => {
    expect(asksToRun("Please ask me again to confirm the last step.")).toBe(false);
  });
});
