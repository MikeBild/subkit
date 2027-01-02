import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("an audit journey that stops early names the step and the error in its receipt", () => {
  const dir = mkdtempSync(join(tmpdir(), "audit-receipt-"));
  try {
    const path = join(dir, "journey.json");
    const interruption = { stage: "open-selected-event", error: "Timeout 10000ms exceeded" };
    const receipt = (report: Record<string, unknown>) => {
      writeFileSync(path, JSON.stringify({ release: "v1", observations: [], ...report }));
      const output = execFileSync(
        "python3",
        ["-B", "qa/cloud/operational_receipt.py", "audit-incident", path, "v1"],
        { encoding: "utf8" },
      );
      return JSON.parse(output).cases[0];
    };
    const stopped = receipt({ result: "incomplete", interruption });
    expect(stopped.status).toBe("inconclusive");
    expect(stopped.steps[0].actual).toEqual({ interruption, observations: [] });
    expect(receipt({ result: "passed" }).status).toBe("passed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
