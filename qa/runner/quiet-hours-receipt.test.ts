import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const first = "needs-you-visible-outside-saved-working-hours";
const second = "needs-you-retains-identical-item-under-daily-mode";
const item = { id: "approval-A", reason: "version_awaiting_approval", label: "Example" };
const before = { id: first, status: "passed", actual: { visible_item: item } };
const after = { id: second, status: "passed", actual: item };

function attention(...cases: unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), "quiet-review-"));
  try {
    const path = join(dir, "observations.json");
    writeFileSync(path, JSON.stringify({ release: "v1", cases }));
    const result = JSON.parse(
      execFileSync(
        "python3",
        ["-B", "qa/cloud/operational_receipt.py", "quiet-hours", path, "v1"],
        { encoding: "utf8" },
      ),
    );
    return result.cases.find(
      (row: { id: string }) =>
        row.id === "notification-settings-keep-attention-visible-during-quiet-hours",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("quiet-hour approval needs both observations with the same identity", () => {
  const match = attention(before, after);
  expect(match.status).toBe("passed");

  expect(attention(before).status).toBe("inconclusive");
  expect(attention(after).status).toBe("inconclusive");
  expect(attention(before, { ...after, actual: { ...item, id: "" } }).status).toBe("inconclusive");
  expect(attention({ ...before, status: "needs_review" }, after).status).toBe("inconclusive");
  expect(match.steps[1].actual.id).toBe(second);
  expect(attention(before, { ...after, status: "needs_review" }).status).toBe("inconclusive");
  expect(attention(before, { ...after, actual: { ...item, id: "approval-B" } }).status).toBe(
    "failed",
  );
  expect(attention(before, { ...after, actual: { ...item, reason: "other" } }).status).toBe(
    "failed",
  );
  expect(attention({ ...before, actual: {} }, after).status).toBe("inconclusive");
});
