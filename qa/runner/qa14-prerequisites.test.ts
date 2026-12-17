import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ids = [
  "integration-connector-invalid-environment-filter-recovers",
  "integration-connector-name-order-ignores-case",
  "integration-connector-offset-past-last-retains-filtered-total",
];
const storage = {
  QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  QA_EXTERNAL_OBJECT_STORAGE_BUCKET: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY: "synthetic",
};
async function probe(selected: string[], missing: string[], compose = false, offline = false) {
  const dir = await mkdtemp(join(tmpdir(), "qa14-prerequisites-"));
  try {
    await writeFile(join(dir, "reservation.json"), JSON.stringify({ selectedCases: selected }));
    const env: Record<string, string | undefined> = {
      ...process.env,
      ...storage,
      ...(offline ? { QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:1" } : {}),
      REAL_STORAGE_PROBE: offline ? "1" : "0",
      QA_EXTERNAL_DATABASE_URL: "postgres://synthetic",
      QA_RESULTS: dir,
      QA_PIN_TAG: "synthetic",
      COMPOSE_AVAILABLE: compose ? "0" : "1",
    };
    for (const key of missing) delete env[key];
    // Replace startup boundaries only: execute the real local.sh prerequisite/receipt path.
    const child = Bun.spawn(
      [
        "bash",
        "-c",
        `qa_launcher_begin() { export QA_JOURNEY_DIR="$1"; }
source() { :; }
docker() { return "$COMPOSE_AVAILABLE"; }
bun() { if [[ $REAL_STORAGE_PROBE == 1 ]]; then command bun "$@"; fi; }
python3() { exit 91; }
. qa/mcp/qa14/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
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

for (const id of ids) {
  for (const key of Object.keys(storage)) {
    test(`${id}: missing ${key} blocks with a receipt before startup`, async () => {
      const result = await probe([id], [key]);
      expect(result.status, result.stderr).toBe(77);
      expect(result.receipt.status).toBe("blocked");
      expect(result.receipt.attempts).toHaveLength(1);
      expect(result.receipt.attempts[0]).toMatchObject({ id, status: "blocked" });
      expect(result.receipt.attempts[0].reason).toMatch(/object storage/i);
      expect(result.receipt.attempts[0].reason).toContain(key);
    });
  }
}

test("missing PostgreSQL still blocks every selected journey", async () => {
  const result = await probe(ids, ["QA_EXTERNAL_DATABASE_URL"]);
  expect(result.status).toBe(77);
  expect(result.receipt.attempts.map((attempt: { id: string }) => attempt.id)).toEqual(ids);
  for (const attempt of result.receipt.attempts) {
    expect(attempt.status).toBe("blocked");
    expect(attempt.reason).toContain("PostgreSQL");
  }
});

test("complete external bindings proceed without Docker and with the default storage region", async () => {
  const result = await probe(ids, ["QA_EXTERNAL_OBJECT_STORAGE_REGION"]);
  expect(result.status).toBe(91);
  expect(result.receipt).toBeNull();
});

test("Docker Compose storage remains available when no external endpoint is selected", async () => {
  const result = await probe(ids, Object.keys(storage), true);
  expect(result.status).toBe(91);
  expect(result.receipt).toBeNull();
});

test("an incomplete explicit external store blocks even when Compose is available", async () => {
  const result = await probe(ids, ["QA_EXTERNAL_OBJECT_STORAGE_BUCKET"], true);
  expect(result.status).toBe(77);
  expect(result.receipt.attempts).toHaveLength(3);
  for (const attempt of result.receipt.attempts) expect(attempt.status).toBe("blocked");
});

for (const selected of [...ids.map((id) => [id]), ids]) {
  test(`AC-4: refused object storage blocks ${selected.join(", ")} with a receipt`, async () => {
    const result = await probe(selected, [], false, true);
    expect(result.status, result.stderr).toBe(77);
    expect(result.receipt?.status).toBe("blocked");
    expect(result.receipt?.attempts.map((attempt: { id: string }) => attempt.id)).toEqual(selected);
    for (const attempt of result.receipt.attempts) {
      expect(attempt.status).toBe("blocked");
      expect(attempt.reason).toMatch(/object storage/i);
    }
  });
}
