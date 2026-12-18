import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ids = [
  "integration-disabled-connectors-excluded-from-unhealthy-inventory",
  "integration-environment-filter-selects-independent-mcp-detail",
  "knowledge-mcp-reader-matches-category-to-http-catalog",
  "mcp-app-budget-day-follows-assistant-timezone",
];
const storage = {
  QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  QA_EXTERNAL_OBJECT_STORAGE_BUCKET: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID: "synthetic",
  QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY: "synthetic",
};
async function probe(
  selected: string[],
  missing: string[],
  compose = false,
  offline = false,
  databaseOffline = false,
  probeFailure = false,
) {
  const dir = await mkdtemp(join(tmpdir(), "qa14473-prerequisites-"));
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
      ...(offline ? { QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:1" } : {}),
      REAL_STORAGE_PROBE: offline ? "1" : "0",
      QA_EXTERNAL_DATABASE_URL: databaseOffline
        ? "postgres://synthetic:private-password@127.0.0.1:1/journeys"
        : "postgres://synthetic",
      PROBE_FAILURE: probeFailure ? "1" : "0",
      REAL_DATABASE_PROBE: databaseOffline ? "1" : "0",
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
        `qa_launcher_begin() { [[ ! -e "$QA_RESULTS/result.json" ]] || exit 92; export QA_JOURNEY_DIR="$1"; }
source() { :; }
docker() { return "$COMPOSE_AVAILABLE"; }
bun() { if [[ $PROBE_FAILURE == 1 && $1 == */database-ready.mjs ]]; then return 42; fi; if [[ $1 == */storage-ready.mjs && $REAL_STORAGE_PROBE == 1 || $1 == */database-ready.mjs && $REAL_DATABASE_PROBE == 1 ]]; then command bun "$@"; fi; }
python3() { exit 91; }
. qa/mcp/qa14473/local.sh "$QA_RESULTS" "$QA_RESULTS/reservation.json"`,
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
  expect(result.receipt.attempts).toHaveLength(ids.length);
  for (const attempt of result.receipt.attempts) expect(attempt.status).toBe("blocked");
});

for (const selected of [...ids.map((id) => [id]), ids]) {
  test(`AC-5: refused object storage blocks ${selected.join(", ")} with a receipt`, async () => {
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

for (const selected of [...ids.map((id) => [id]), ids]) {
  test(`AC-5: refused PostgreSQL replaces stale pass for ${selected.join(", ")}`, async () => {
    const result = await probe(selected, [], false, false, true);
    expect(result.status, result.stderr).toBe(77);
    expect(result.receipt?.status).toBe("blocked");
    expect(result.receipt?.attempts.map((attempt: { id: string }) => attempt.id)).toEqual(selected);
    for (const attempt of result.receipt.attempts) {
      expect(attempt.status).toBe("blocked");
      expect(attempt.reason).toMatch(/PostgreSQL/);
    }
    expect(JSON.stringify(result)).not.toMatch(/private-password|postgres:\/\/|127\.0\.0\.1/);
  });
}

test("unrelated probe failures remain failures rather than blocked receipts", async () => {
  const result = await probe(ids, [], false, false, false, true);
  expect(result.status).toBe(42);
  expect(result.receipt).toBeNull();
});

test("PostgreSQL readiness bounds a server that accepts but never replies", async () => {
  const sockets = new Set<import("bun").Socket>();
  const server = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(socket) {
        sockets.add(socket);
      },
      data() {},
      close(socket) {
        sockets.delete(socket);
      },
    },
  });
  try {
    const child = Bun.spawn(["bun", "qa/mcp/qa14473/database-ready.mjs"], {
      env: {
        ...process.env,
        QA_EXTERNAL_DATABASE_URL: `postgres://synthetic@127.0.0.1:${server.port}/journeys`,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await child.exited).toBe(77);
    expect(await new Response(child.stderr).text()).toBe("");
    expect(await new Response(child.stdout).text()).toBe("");
  } finally {
    for (const socket of sockets) socket.end();
    server.stop(true);
  }
}, 15000);
