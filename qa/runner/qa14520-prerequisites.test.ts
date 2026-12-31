import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ids = [
  "maintainer-route-future-events-after-active-subscription-retarget",
  "member-manage-notification-inbox",
  "on-call-replay-selected-failed-outbound-delivery",
];
const storage = {
  QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  QA_EXTERNAL_OBJECT_STORAGE_BUCKET: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY: "synthetic",
};
// Run the real local.sh prerequisite path with the startup boundaries replaced.
async function probe(selected: string[], missing: string[], databaseOffline = false) {
  const dir = await mkdtemp(join(tmpdir(), "qa14520-prerequisites-"));
  try {
    await writeFile(join(dir, "reservation.json"), JSON.stringify({ selectedCases: selected }));
    if (databaseOffline)
      await writeFile(
        join(dir, "result.json"),
        JSON.stringify({ status: "passed", attempts: ids.map((id) => ({ id, status: "passed" })) }),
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
docker() { return 1; }
bun() { if [[ $1 == */database-ready.mjs && $REAL_DATABASE_PROBE == 1 ]]; then command bun "$@"; fi; }
python3() { exit 91; }
. qa/cli/qa14520/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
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
    const result = await probe([id], ["QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY"]);
    expect(result.status, result.stderr).toBe(77);
    expect(result.receipt.attempts).toEqual([expect.objectContaining({ id, status: "blocked" })]);
    expect(result.receipt.attempts[0].reason).toMatch(/object storage/i);
  });

test("Edge: missing PostgreSQL blocks every selected journey", async () => {
  const result = await probe(ids, ["QA_EXTERNAL_DATABASE_URL"]);
  expect(result.status).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  expect(result.receipt.attempts.map((attempt: { id: string }) => attempt.id)).toEqual(ids);
  for (const attempt of result.receipt.attempts) expect(attempt.reason).toContain("PostgreSQL");
});

test("Edge: refused PostgreSQL replaces a stale pass and leaks no credentials", async () => {
  const result = await probe(ids, [], true);
  expect(result.status, result.stderr).toBe(77);
  expect(result.receipt.status).toBe("blocked");
  for (const attempt of result.receipt.attempts) expect(attempt.status).toBe("blocked");
  expect(JSON.stringify(result)).not.toMatch(/private-password|postgres:\/\//);
});

test("complete external bindings proceed to startup without Docker", async () => {
  const result = await probe(ids, []);
  expect(result.status).toBe(91);
  expect(result.receipt).toBeNull();
});

// ---- The doctor suite owns its PostgreSQL ----

const doctorId = "operator-doctor-identifies-database-behind-live-engine-as-not-ready";
async function run(script: string, env: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "qa14520-doctor-"));
  try {
    await writeFile(join(dir, "reservation.json"), JSON.stringify({ selectedCases: [doctorId] }));
    const child = Bun.spawn(["bash", "-c", script], {
      env: { ...process.env, QA_RESULTS: dir, QA_PIN_TAG: "synthetic", ...env },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [status, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    const receipt = await readFile(join(dir, "result.json"), "utf8").catch(() => null);
    return { status, stdout, stderr, receipt: receipt ? JSON.parse(receipt) : null };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("Edge: doctor without Docker and PostgreSQL binaries exits 77 and ignores a shared database", async () => {
  const result = await run(
    `source qa/cli/qa14520-doctor/database.sh
qa_launcher_begin() { export QA_JOURNEY_DIR="$1"; }
qa_launcher_cleanup() { :; }
source() { :; }
docker() { return 1; }
python3() { exit 91; }
. qa/cli/qa14520-doctor/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
    {
      QA_POSTGRES_BIN: "/nonexistent",
      QA_EXTERNAL_DATABASE_URL: "postgres://synthetic:private-password@127.0.0.1:1/journeys",
    },
  );
  expect(result.status, result.stderr).toBe(77);
  expect(result.receipt.attempts).toEqual([
    expect.objectContaining({ id: doctorId, status: "blocked" }),
  ]);
  expect(result.receipt.attempts[0].reason).toContain("PostgreSQL is unavailable");
  expect(JSON.stringify(result)).not.toContain("private-password");
});

test("AC-4: with Docker only the postgres service of the launcher's project stops and starts", async () => {
  const result = await run(
    `docker() { echo "docker $*"; }
source qa/cli/qa14520-doctor/database.sh
doctor_database_control stop
doctor_database_control start`,
    { QA_LAUNCHER_PROJECT: "qa-synthetic", QA_RUNTIME: "/runtime", QA_DOCTOR_PG_DIR: "" },
  );
  expect(result.status, result.stderr).toBe(0);
  const compose = "docker compose -p qa-synthetic -f /runtime/evidence/docker-compose.yml";
  expect(result.stdout.trim().split("\n")).toEqual([
    `${compose} stop postgres`,
    `${compose} up -d --wait --wait-timeout 90 postgres`,
  ]);
});
