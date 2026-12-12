import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a timeout after a passing comparison keeps the interrupted persona step inconclusive", async () => {
  const runtime = await mkdtemp(join(tmpdir(), "persona-receipt-"));
  const env = { ...process.env, QA_RUNTIME: runtime, QA_RELEASE_TAG: "fixture" };
  try {
    execFileSync("node", ["qa/personas/results.mjs", "prepare"], { env });
    execFileSync("node", ["--input-type=module", "-"], {
      env,
      input: `
        import * as receipt from "./qa/personas/results.mjs";
        receipt.startCase("first-cockpit");
        receipt.beginStep("en-authenticate");
        receipt.recordComparison("equal", 200, 200, true);
        receipt.beginStep("en-navigation");
        receipt.recordComparison("equal", "Inbox", "Inbox", true);
        receipt.finishCase("first-cockpit", "failed", { kind: "TimeoutError" });
      `,
    });
    const data = JSON.parse(await readFile(join(runtime, "evidence/first-cockpit.json"), "utf8"));
    expect(data.status).toBe("failed");
    expect(data.steps.map((step: { status: string }) => step.status)).toEqual([
      "passed",
      "inconclusive",
      "unexecuted",
      "unexecuted",
    ]);
    expect(data.steps[1].actual.comparisons[0].passed).toBe(true);
  } finally {
    await rm(runtime, { recursive: true, force: true });
  }
});
