import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = "qa/cockpit/qa14525/local.sh";
const ids = [
  "chat-member-finds-task-run-only-via-task",
  "chat-member-renew-personal-rule-and-verify-expiry",
  "cli-clipper-install-update-preserves-and-selects-profile-destination",
  "cli-refuse-restore-of-current-file-version",
];
const storage = {
  QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  QA_EXTERNAL_OBJECT_STORAGE_BUCKET: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY: "synthetic",
};
// Run the real local.sh prerequisite path with the startup boundaries replaced.
async function probe(
  script: string,
  selected: string[],
  missing: string[],
  databaseOffline = false,
) {
  const dir = await mkdtemp(join(tmpdir(), "qa14525-prerequisites-"));
  try {
    await writeFile(join(dir, "reservation.json"), JSON.stringify({ selectedCases: selected }));
    if (databaseOffline)
      await writeFile(
        join(dir, "result.json"),
        JSON.stringify({
          status: "passed",
          attempts: selected.map((id) => ({ id, status: "passed" })),
        }),
      );
    const env: Record<string, string | undefined> = {
      ...process.env,
      ...storage,
      QA_EXTERNAL_DATABASE_URL: databaseOffline
        ? "postgres://synthetic:private-password@127.0.0.1:1/journeys"
        : "postgres://synthetic",
      REAL_DATABASE_PROBE: databaseOffline ? "1" : "0",
      QA_RESULTS: dir,
      QA_PIN_TAG: "synthetic",
    };
    for (const key of missing) delete env[key];
    const child = Bun.spawn(
      [
        "bash",
        "-c",
        `qa_launcher_begin() { [[ ! -e "$QA_RESULTS/result.json" ]] || exit 92; export QA_JOURNEY_DIR="$1"; }
source() { :; }
qa_launcher_require_chromium() { :; }
docker() { return 1; }
bun() { if [[ $1 == */database-ready.mjs && $REAL_DATABASE_PROBE == 1 ]]; then command bun "$@"; fi; }
python3() { exit 91; }
. ${script} "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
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

for (const id of ids)
  test(`Edge: ${id} without object storage credentials exits 77 with a blocked receipt`, async () => {
    const result = await probe(script, [id], ["QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY"]);
    expect(result.status, result.stderr).toBe(77);
    expect(result.receipt.attempts).toEqual([expect.objectContaining({ id, status: "blocked" })]);
    expect(result.receipt.attempts[0].reason).toMatch(/object storage/i);
  });

test(`Edge: ${script} without PostgreSQL blocks every selected journey`, async () => {
  const result = await probe(script, ids, ["QA_EXTERNAL_DATABASE_URL"]);
  expect(result.status).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  expect(result.receipt.attempts.map((attempt: { id: string }) => attempt.id)).toEqual(ids);
  for (const attempt of result.receipt.attempts) expect(attempt.reason).toContain("PostgreSQL");
});

test(`Edge: ${script} with refused PostgreSQL replaces a stale pass and leaks no credentials`, async () => {
  const result = await probe(script, ids, [], true);
  expect(result.status, result.stderr).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  for (const attempt of result.receipt.attempts) expect(attempt.status).toBe("blocked");
  expect(JSON.stringify(result)).not.toMatch(/private-password|postgres:\/\//);
});

test(`${script} with complete external bindings proceeds to startup without Docker`, async () => {
  const result = await probe(script, ids, []);
  expect(result.status).toBe(91);
  expect(result.receipt).toBeNull();
});
