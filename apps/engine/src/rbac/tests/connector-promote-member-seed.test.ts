import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { permissions, rolePermissions } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { seedBuiltinRolesAndPermissions } from "../seed.ts";

let ctx: TestDb;

beforeAll(async () => {
  ctx = await createTestDb("connector_promote_member_seed");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function promotePermissionId(): Promise<string> {
  const [row] = await ctx.db
    .select({ id: permissions.id })
    .from(permissions)
    .where(eq(permissions.name, "connector:promote"));
  if (!row) throw new Error("connector:promote permission missing");
  return row.id;
}

async function holds(roleId: string, permissionId: string): Promise<boolean> {
  const rows = await ctx.db
    .select({ role_id: rolePermissions.role_id })
    .from(rolePermissions)
    .where(
      and(eq(rolePermissions.role_id, roleId), eq(rolePermissions.permission_id, permissionId)),
    );
  return rows.length > 0;
}

test("members who may activate workflows may also move their connectors to Production, after an upgrade too", async () => {
  const ids = await seedBuiltinRolesAndPermissions(ctx.db);
  const promote = await promotePermissionId();
  expect(await holds(ids.member, promote)).toBe(true);
  expect(await holds(ids.admin, promote)).toBe(true);
  expect(await holds(ids.enduser, promote)).toBe(false);
  expect(await holds(ids.portal_token_user, promote)).toBe(false);

  await ctx.db
    .delete(rolePermissions)
    .where(
      and(eq(rolePermissions.role_id, ids.member), eq(rolePermissions.permission_id, promote)),
    );
  expect(await holds(ids.member, promote)).toBe(false);

  await seedBuiltinRolesAndPermissions(ctx.db);

  expect(await holds(ids.member, promote)).toBe(true);
});
