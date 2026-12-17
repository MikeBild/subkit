import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { apiKeys, systemAccounts, users } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { seedTenant, type TenantRow } from "../../test-helpers/seed.ts";
import { linkActorStillActive } from "./download-link-actor.ts";

const NOW = new Date(FROZEN_NOW);
const EARLIER = new Date(FROZEN_NOW - 60_000);
const LATER = new Date(FROZEN_NOW + 60_000);
const MISSING = "00000000-0000-4000-8000-00000000beef";

let tdb: TestDb;
let tenant: TenantRow;
let suspended: TenantRow;
let deletedTenant: TenantRow;
let memberRole = "";
let keySeq = 0;

beforeAll(async () => {
  tdb = await createTestDb("download-link-actor");
  tenant = await seedTenant(tdb.db, { slug: "link-actor-home" });
  suspended = await seedTenant(tdb.db, { slug: "link-actor-suspended", status: "suspended" });
  deletedTenant = await seedTenant(tdb.db, { slug: "link-actor-deleted", deleted_at: EARLIER });
  memberRole = await builtinRoleId(tdb.db, "member");
});

afterAll(async () => {
  await tdb.cleanup();
});

async function seedUser(
  tenant_id: string,
  label: string,
  overrides: Partial<typeof users.$inferInsert> = {},
): Promise<string> {
  const [row] = await tdb.db
    .insert(users)
    .values({ tenant_id, email: `${label}@example.test`, role_id: memberRole, ...overrides })
    .returning({ id: users.id });
  if (!row) throw new Error("user fixture missing");
  return row.id;
}

async function seedAccount(
  tenant_id: string,
  name: string,
  overrides: Partial<typeof systemAccounts.$inferInsert> = {},
): Promise<string> {
  const [row] = await tdb.db
    .insert(systemAccounts)
    .values({ tenant_id, name, role_id: memberRole, ...overrides })
    .returning({ id: systemAccounts.id });
  if (!row) throw new Error("system account fixture missing");
  return row.id;
}

async function seedKey(
  tenant_id: string,
  user_id: string,
  overrides: Partial<typeof apiKeys.$inferInsert> = {},
): Promise<string> {
  keySeq += 1;
  const [row] = await tdb.db
    .insert(apiKeys)
    .values({
      tenant_id,
      user_id,
      prefix: `sk_link_actor_${keySeq}`,
      token_sha256: `sha-${keySeq}`,
      scopes: ["file:read"],
      ...overrides,
    })
    .returning({ id: apiKeys.id });
  if (!row) throw new Error("api key fixture missing");
  return row.id;
}

describe("linkActorStillActive", () => {
  test("an active user in an active workspace may still redeem", async () => {
    const userId = await seedUser(tenant.id, "actor-active");
    expect(
      await linkActorStillActive(
        tdb.db,
        { tenant_id: tenant.id, principal_kind: "user", principal_id: userId },
        NOW,
      ),
    ).toBe(true);
  });

  test("a suspended or deleted workspace stops every link", async () => {
    for (const home of [suspended, deletedTenant]) {
      const userId = await seedUser(home.id, `actor-in-${home.slug}`);
      expect(
        await linkActorStillActive(
          tdb.db,
          { tenant_id: home.id, principal_kind: "user", principal_id: userId },
          NOW,
        ),
        home.slug,
      ).toBe(false);
    }
  });

  test("a disabled, deleted, missing or foreign user stops the link", async () => {
    const disabled = await seedUser(tenant.id, "actor-disabled", { status: "disabled" });
    const deleted = await seedUser(tenant.id, "actor-deleted", { deleted_at: EARLIER });
    const other = await seedTenant(tdb.db, { slug: "link-actor-other" });
    const foreign = await seedUser(other.id, "actor-foreign");
    for (const [name, principal_id] of [
      ["disabled", disabled],
      ["deleted", deleted],
      ["missing", MISSING],
      ["foreign", foreign],
    ] as const) {
      expect(
        await linkActorStillActive(
          tdb.db,
          { tenant_id: tenant.id, principal_kind: "user", principal_id },
          NOW,
        ),
        name,
      ).toBe(false);
    }
  });

  test("the API key must still exist, be unrevoked and not have expired", async () => {
    const userId = await seedUser(tenant.id, "actor-key-owner");
    const actor = (api_key_id: string) => ({
      tenant_id: tenant.id,
      principal_kind: "user" as const,
      principal_id: userId,
      api_key_id,
    });
    const live = await seedKey(tenant.id, userId);
    const notYetExpired = await seedKey(tenant.id, userId, { expires_at: LATER });
    const revoked = await seedKey(tenant.id, userId, { revoked_at: EARLIER });
    const expired = await seedKey(tenant.id, userId, { expires_at: EARLIER });
    const expiringNow = await seedKey(tenant.id, userId, { expires_at: NOW });
    expect(await linkActorStillActive(tdb.db, actor(live), NOW)).toBe(true);
    expect(await linkActorStillActive(tdb.db, actor(notYetExpired), NOW)).toBe(true);
    expect(await linkActorStillActive(tdb.db, actor(revoked), NOW)).toBe(false);
    expect(await linkActorStillActive(tdb.db, actor(expired), NOW)).toBe(false);
    expect(await linkActorStillActive(tdb.db, actor(expiringNow), NOW)).toBe(false);
    expect(await linkActorStillActive(tdb.db, actor(MISSING), NOW)).toBe(false);
  });

  test("a key from another workspace does not count", async () => {
    const userId = await seedUser(tenant.id, "actor-cross-key");
    const other = await seedTenant(tdb.db, { slug: "link-actor-key-other" });
    const otherUser = await seedUser(other.id, "actor-cross-key-owner");
    const foreignKey = await seedKey(other.id, otherUser);
    expect(
      await linkActorStillActive(
        tdb.db,
        {
          tenant_id: tenant.id,
          principal_kind: "user",
          principal_id: userId,
          api_key_id: foreignKey,
        },
        NOW,
      ),
    ).toBe(false);
  });

  test("a system account counts while it exists and is not deleted", async () => {
    const live = await seedAccount(tenant.id, "actor-bot");
    const deleted = await seedAccount(tenant.id, "actor-bot-deleted", { deleted_at: EARLIER });
    const actor = (principal_id: string) => ({
      tenant_id: tenant.id,
      principal_kind: "system_account" as const,
      principal_id,
    });
    expect(await linkActorStillActive(tdb.db, actor(live), NOW)).toBe(true);
    expect(await linkActorStillActive(tdb.db, actor(deleted), NOW)).toBe(false);
    expect(await linkActorStillActive(tdb.db, actor(MISSING), NOW)).toBe(false);
  });
});
