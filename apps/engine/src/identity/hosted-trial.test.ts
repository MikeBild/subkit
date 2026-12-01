import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { authIdentities, tenants } from "../db/schema/index.ts";
import { createTestDb, type TestDb } from "../db/tests/setup.ts";
import { createDeterministicUuidFactory } from "../test-helpers/determinism/ids.ts";
import { configureHostedPolicyForTests } from "../test-helpers/hosted-policy.ts";
import {
  commitHostedTrialTurn,
  grantHostedTrial,
  HOSTED_TRIAL_DURATION_MS,
  HOSTED_TRIAL_RESERVATION_MS,
  hostedTrialStatus,
  refundHostedTrialTurn,
  reserveHostedTrialTurn,
} from "./persistence/hosted-trial.ts";

const nextId = createDeterministicUuidFactory(46);
let testDb: TestDb;
let tenant_id = "";
let identity_id = "";

beforeEach(async () => {
  testDb = await createTestDb("hosted-trial");
  await configureHostedPolicyForTests(testDb.db, testDb.url);
  await testDb.db.execute(
    sql`UPDATE subkit.runtime_config_revisions SET document = jsonb_set(document, '{storage,hosted,tenant_bytes}', '"50000000"'::jsonb) WHERE revision = (SELECT active_revision FROM subkit.runtime_config_state WHERE key = 'runtime')`,
  );
  const [identity] = await testDb.db
    .insert(authIdentities)
    .values({
      issuer_url: "https://issuer.example.test",
      subject: nextId(),
      email: "owner@example.test",
    })
    .returning();
  if (!identity) throw new Error("identity fixture failed");
  identity_id = identity.id;
  const [tenant] = await testDb.db
    .insert(tenants)
    .values({
      slug: nextId(),
      display_name: "Trial",
      origin: "self_service",
      owner_identity_id: identity_id,
    })
    .returning();
  if (!tenant) throw new Error("tenant fixture failed");
  tenant_id = tenant.id;
});

afterEach(async () => {
  if (testDb) await testDb.cleanup();
});

describe("hosted AI trial", () => {
  test("is granted once and expires after seven days", async () => {
    const now = new Date("2026-12-01T10:00:00.000Z");
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id, now });
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id, now });
    expect(await hostedTrialStatus(testDb.db, { tenant_id, now })).toEqual({
      eligible: true,
      state: "available",
      expires_at: new Date(now.getTime() + HOSTED_TRIAL_DURATION_MS),
      messages_remaining: 3,
    });
    expect(
      await hostedTrialStatus(testDb.db, {
        tenant_id,
        now: new Date(now.getTime() + HOSTED_TRIAL_DURATION_MS),
      }),
    ).toMatchObject({ eligible: false, messages_remaining: 0 });
  });

  test("one verified identity cannot claim another workspace allowance", async () => {
    const [other] = await testDb.db
      .insert(tenants)
      .values({
        slug: nextId(),
        display_name: "Another workspace",
      })
      .returning();
    if (!other) throw new Error("Missing second workspace fixture");
    await Promise.all(
      [tenant_id, other.id].map((id) =>
        grantHostedTrial(testDb.db, { tenant_id: id, owner_identity_id: identity_id }),
      ),
    );
    const results = await Promise.all(
      [tenant_id, other.id].map((id) => hostedTrialStatus(testDb.db, { tenant_id: id })),
    );
    expect(results.filter((result) => result.eligible)).toHaveLength(1);
  });

  test("concurrent reservations cannot exceed three slots", async () => {
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id });
    const results = await Promise.all(
      ["a", "b", "c", "d", "e"].map((idempotency_key) =>
        reserveHostedTrialTurn(testDb.db, { tenant_id, idempotency_key, max_cost_eur: 0.01 }),
      ),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(3);
    expect(
      results.filter((result) => !result.ok && result.code === "messages_exhausted"),
    ).toHaveLength(2);
  });

  test("the UTC day rolls over independently of the lifetime ceiling", async () => {
    const first = new Date("2026-12-01T23:59:59Z");
    const next = new Date("2026-12-02T00:00:01Z");
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id, now: first });
    const reserve = (idempotency_key: string, max_cost_eur: number, now: Date) =>
      reserveHostedTrialTurn(testDb.db, { tenant_id, idempotency_key, max_cost_eur, now });
    expect((await reserve("last-of-day", 10, first)).ok).toBe(true);
    expect(await reserve("before-rollover", 1, first)).toEqual({
      ok: false,
      code: "daily_budget_exhausted",
    });
    expect((await reserve("first-next-day", 1, next)).ok).toBe(true);
    await testDb.db.execute(
      sql`UPDATE hosted_trial_operator_budgets SET reserved_eur = 100 WHERE bucket = 'total'`,
    );
    expect(await reserve("lifetime-limit", 1, next)).toEqual({
      ok: false,
      code: "total_budget_exhausted",
    });
  });

  test("uses three messages, makes retries free, and refuses a fourth", async () => {
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id });
    for (const key of ["one", "two", "three"]) {
      expect(
        await reserveHostedTrialTurn(testDb.db, {
          tenant_id,
          idempotency_key: key,
          max_cost_eur: 0.01,
        }),
      ).toMatchObject({ ok: true, replay: false });
    }
    expect(
      await reserveHostedTrialTurn(testDb.db, {
        tenant_id,
        idempotency_key: "three",
        max_cost_eur: 0.01,
      }),
    ).toMatchObject({ ok: true, replay: true });
    expect(
      await reserveHostedTrialTurn(testDb.db, {
        tenant_id,
        idempotency_key: "four",
        max_cost_eur: 0.01,
      }),
    ).toEqual({ ok: false, code: "messages_exhausted" });
  });

  test("rejects a reservation beyond the daily operator ceiling and refunds a known failure", async () => {
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id });
    expect(
      await reserveHostedTrialTurn(testDb.db, {
        tenant_id,
        idempotency_key: "expensive-one",
        max_cost_eur: 6,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await reserveHostedTrialTurn(testDb.db, {
        tenant_id,
        idempotency_key: "expensive-two",
        max_cost_eur: 6,
      }),
    ).toEqual({ ok: false, code: "daily_budget_exhausted" });
    await refundHostedTrialTurn(testDb.db, { tenant_id, idempotency_key: "expensive-one" });
    expect(await hostedTrialStatus(testDb.db, { tenant_id })).toMatchObject({
      eligible: true,
      messages_remaining: 3,
    });
  });

  test("reclaims crashed slot holds without releasing provider cost or reusing their fence", async () => {
    const started = new Date("2026-12-01T10:00:00.000Z");
    const recovered = new Date(started.getTime() + HOSTED_TRIAL_RESERVATION_MS + 1);
    await grantHostedTrial(testDb.db, { tenant_id, owner_identity_id: identity_id, now: started });
    await reserveHostedTrialTurn(testDb.db, {
      tenant_id,
      idempotency_key: "crashed-turn",
      max_cost_eur: 0.01,
      now: started,
    });

    expect(await hostedTrialStatus(testDb.db, { tenant_id, now: recovered })).toMatchObject({
      eligible: true,
      messages_remaining: 3,
    });
    await commitHostedTrialTurn(testDb.db, {
      tenant_id,
      idempotency_key: "crashed-turn",
      now: recovered,
    });
    expect(
      await reserveHostedTrialTurn(testDb.db, {
        tenant_id,
        idempotency_key: "crashed-turn",
        max_cost_eur: 0.01,
        now: recovered,
      }),
    ).toMatchObject({ ok: true, replay: true });
    expect(
      await reserveHostedTrialTurn(testDb.db, {
        tenant_id,
        idempotency_key: "new-turn",
        max_cost_eur: 0.01,
        now: recovered,
      }),
    ).toMatchObject({ ok: true, replay: false });
    const budgets = await testDb.db.execute(
      sql`SELECT reserved_eur FROM hosted_trial_operator_budgets WHERE bucket = 'total'`,
    );
    expect(Number(budgets.rows[0]?.reserved_eur)).toBe(0.02);
  });
});
