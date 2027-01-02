import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ids = [
  "operator-maintenance-stop-finishes-gracefully-and-reopens-result",
  "operator-persist-upload-in-configured-filesystem-root",
  "operator-recover-startup-from-missing-storage-parent",
  "operator-refuse-activation-of-superseded-runtime-candidate",
];
// Run the real local.sh prerequisite path with the startup boundaries replaced.
async function probe(database: "missing" | "offline" | "bound") {
  const databaseOffline = database === "offline";
  const dir = await mkdtemp(join(tmpdir(), "ui29-prerequisites-"));
  try {
    await writeFile(join(dir, "reservation.json"), JSON.stringify({ selectedCases: ids }));
    if (databaseOffline)
      await writeFile(
        join(dir, "result.json"),
        JSON.stringify({ status: "passed", attempts: ids.map((id) => ({ id, status: "passed" })) }),
      );
    const env: Record<string, string | undefined> = {
      ...process.env,
      QA_EXTERNAL_DATABASE_URL: databaseOffline
        ? "postgres://synthetic:private-password@127.0.0.1:1/journeys"
        : "postgres://synthetic",
      REAL_DATABASE_PROBE: databaseOffline ? "1" : "0",
      QA_RESULTS: dir,
      QA_PIN_TAG: "synthetic",
    };
    if (database === "missing") delete env.QA_EXTERNAL_DATABASE_URL;
    const child = Bun.spawn(
      [
        "bash",
        "-c",
        `qa_launcher_begin() { [[ ! -e "$QA_RESULTS/result.json" ]] || exit 92; export QA_JOURNEY_DIR="$1"; }
source() { :; }
docker() { return 1; }
bun() { if [[ $1 == */database-ready.mjs && $REAL_DATABASE_PROBE == 1 ]]; then command bun "$@"; fi; }
python3() { exit 91; }
. qa/cli/ui29/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
      ],
      { env, stdout: "pipe", stderr: "pipe" },
    );
    const [status, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    const receipt = await readFile(join(dir, "result.json"), "utf8").catch(() => null);
    return { status, stderr, receipt: receipt ? JSON.parse(receipt) : null };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("Edge: missing PostgreSQL blocks every selected journey", async () => {
  const result = await probe("missing");
  expect(result.status).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  expect(result.receipt.attempts.map((attempt: { id: string }) => attempt.id)).toEqual(ids);
  for (const attempt of result.receipt.attempts) expect(attempt.reason).toContain("PostgreSQL");
});

test("Edge: refused PostgreSQL replaces a stale pass and leaks no credentials", async () => {
  const result = await probe("offline");
  expect(result.status, result.stderr).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  for (const attempt of result.receipt.attempts) expect(attempt.status).toBe("blocked");
  expect(JSON.stringify(result)).not.toMatch(/private-password|postgres:\/\//);
});

test("an external database proceeds to startup without Docker", async () => {
  const result = await probe("bound");
  expect(result.status).toBe(91);
  expect(result.receipt).toBeNull();
});
