import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pinned = { release: { commit: "pinned" } };
const bulk = { producer: "Bulk retest" };

const cases = [
  ["modern strict", pinned, false, "pinned", true],
  ["modern compatible", pinned, true, "pinned", true],
  ["legacy bulk", bulk, true, "pinned", true],
  ["strict rejects legacy bulk", bulk, false, "pinned", false],
  ["legacy requires bulk producer", { producer: "other" }, true, "pinned", false],
  ["explicit null release", { ...bulk, release: null }, true, "pinned", false],
  ["mismatched reservation", { ...bulk, release: { commit: "other" } }, true, "pinned", false],
  ["mismatched product", bulk, true, "other", false],
] as const;

for (const [label, reservation, legacy, product, accepted] of cases) {
  test(`launcher release binding: ${label}`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "launcher-reservation-"));
    const evidence = join(dir, "evidence");
    const results = join(dir, "results");
    const input = join(dir, "reservation.json");
    try {
      await mkdir(evidence);
      await mkdir(results);
      await writeFile(join(evidence, "release.json"), JSON.stringify({ product_commit: product }));
      await writeFile(input, JSON.stringify(reservation));
      const child = Bun.spawn(
        [
          "bash",
          "-ec",
          'set -uo pipefail; source qa/lib/launcher.sh; qa_launcher_assert_release "$@"',
          "launcher-test",
          "pinned",
          ...(legacy ? ["--legacy-bulk-reservation"] : []),
        ],
        {
          env: {
            ...process.env,
            QA_RUNTIME: dir,
            QA_RESULTS: results,
            QA_LAUNCHER_RESERVATION: input,
          },
        },
      );
      expect((await child.exited) === 0).toBe(accepted);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
