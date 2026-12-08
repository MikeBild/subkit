import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { connectors } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { seedConnector, seedTenant } from "../../test-helpers/seed.ts";
import { claimCircuitProbe, recordCircuitFailure } from "../circuit-breaker.ts";

const BASE_MS = 60_000;

let testDb: TestDb;
let tenantId: string;

beforeAll(async () => {
  testDb = await createTestDb("circuit_concurrency");
  tenantId = (await seedTenant(testDb.db, { slug: "t-circuit", display_name: "Circuit" })).id;
});

afterAll(async () => {
  if (testDb) await testDb.cleanup();
});

async function seed(slug: string): Promise<{ tenant_id: string; id: string }> {
  const c = await seedConnector(testDb.db, { tenant_id: tenantId, slug, display_name: slug });
  await testDb.db
    .update(connectors)
    .set({ circuit_reset_ms: BASE_MS })
    .where(eq(connectors.id, c.id));
  return { tenant_id: tenantId, id: c.id };
}

function refusal(at: number) {
  return { started_at_ms: at, now_ms: at, rate_limited: true, retry_after_ms: null };
}

async function pauseMs(id: string): Promise<number | null> {
  const [row] = await testDb.db
    .select({ pause: connectors.circuit_pause_ms })
    .from(connectors)
    .where(eq(connectors.id, id));
  return row?.pause ?? null;
}

describe("refusals recorded at the same time", () => {
  test("three refusals started after the pause ended grow it once", async () => {
    const connector = await seed("concurrent-grow");
    await recordCircuitFailure(testDb.db, connector, refusal(FROZEN_NOW));
    const after = FROZEN_NOW + BASE_MS;
    const decisions = await Promise.all(
      [1, 2, 3].map(() => recordCircuitFailure(testDb.db, connector, refusal(after))),
    );
    expect(decisions.filter((d) => d?.grows)).toHaveLength(1);
    expect(await pauseMs(connector.id)).toBe(2 * BASE_MS);
  });

  test("three refusals in flight open the pause once", async () => {
    const connector = await seed("concurrent-open");
    const decisions = await Promise.all(
      [1, 2, 3].map(() => recordCircuitFailure(testDb.db, connector, refusal(FROZEN_NOW))),
    );
    expect(decisions.filter((d) => d?.opens)).toHaveLength(1);
    expect(await pauseMs(connector.id)).toBe(BASE_MS);
  });
});

describe("the half-open probe claim", () => {
  test("only one of several engine processes claims the probe", async () => {
    const connector = await seed("claim-across-pools");
    await recordCircuitFailure(testDb.db, connector, refusal(FROZEN_NOW));
    const pools = [1, 2, 3].map(() => new pg.Pool({ connectionString: testDb.url, max: 1 }));
    try {
      const claims = await Promise.all(
        pools.map((pool) => claimCircuitProbe(drizzle(pool), connector, FROZEN_NOW + BASE_MS)),
      );
      expect(claims.filter(Boolean)).toHaveLength(1);
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  });

  test("nobody claims the probe while the pause is on", async () => {
    const connector = await seed("claim-during-pause");
    await recordCircuitFailure(testDb.db, connector, refusal(FROZEN_NOW));
    expect(await claimCircuitProbe(testDb.db, connector, FROZEN_NOW + BASE_MS - 1)).toBe(false);
  });

  test("a probe that never answered can be claimed again after its lease", async () => {
    const connector = await seed("claim-lease");
    await recordCircuitFailure(testDb.db, connector, refusal(FROZEN_NOW));
    const end = FROZEN_NOW + BASE_MS;
    expect(await claimCircuitProbe(testDb.db, connector, end)).toBe(true);
    expect(await claimCircuitProbe(testDb.db, connector, end + 1)).toBe(false);
    expect(await claimCircuitProbe(testDb.db, connector, end + BASE_MS)).toBe(true);
  });
});
