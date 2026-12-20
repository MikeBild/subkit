import { expect, test } from "bun:test";
import { PROFILE_MODES } from "@shared/approval-classes.ts";
import { and, eq } from "drizzle-orm";
import { auditLog, users } from "../../db/schema/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import {
  browserHeaders,
  ctx,
  login,
  setupBrowserMemberships,
} from "../tests/memberships-fixtures.ts";

setupBrowserMemberships();

const endpoint = () => `${ctx.baseUrl}/v1/workspace/approval-classes`;
type Session = Awaited<ReturnType<typeof login>>;
const get = (session: Session) => fetch(endpoint(), { headers: browserHeaders(session) });
const put = (session: Session, body: unknown) =>
  fetch(endpoint(), {
    method: "PUT",
    headers: browserHeaders(session),
    body: JSON.stringify(body),
  });

test("a new workspace reads the standard profile with the fixed kinds listed", async () => {
  const admin = await login("approval-classes-fresh");
  const response = await get(admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    profile: "standard",
    classes: PROFILE_MODES.standard,
    profiles: PROFILE_MODES,
    fixed: ["credentials", "device_sensitive"],
    policy: "approvals.classes",
  });
});

test("an admin picks a profile or sets single kinds; custom modes read as custom; changes are audited", async () => {
  const admin = await login("approval-classes-admin");
  const quick = await put(admin, { profile: "quick" });
  expect(quick.status).toBe(200);
  expect(await quick.json()).toMatchObject({ profile: "quick", classes: PROFILE_MODES.quick });
  const custom = await put(admin, {
    classes: { ...PROFILE_MODES.careful, sign_in: "allow", runs: "allow" },
  });
  expect(await custom.json()).toMatchObject({
    profile: "custom",
    classes: { ...PROFILE_MODES.careful, sign_in: "allow", runs: "allow" },
  });
  expect(await (await get(admin)).json()).toMatchObject({ profile: "custom" });
  const unchanged = await put(admin, {
    classes: { ...PROFILE_MODES.careful, sign_in: "allow", runs: "allow" },
  });
  expect(unchanged.status).toBe(200);
  const entries = await ctx.db
    .select({ after: auditLog.after, actor: auditLog.actor_id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, admin.payload.tenant_id),
        eq(auditLog.action, "workspace.approval_classes_changed"),
      ),
    );
  expect(entries).toHaveLength(2);
  expect(entries.every((entry) => entry.actor === admin.payload.user_id)).toBe(true);
});

test("an admin allows deleting; quick keeps it and still reads as quick, standard resets it", async () => {
  const admin = await login("approval-classes-delete");
  const allowed = { ...PROFILE_MODES.quick, delete_revoke: "allow" };
  expect(await (await put(admin, { classes: allowed })).json()).toMatchObject({
    profile: "quick",
    classes: allowed,
  });
  expect(await (await put(admin, { profile: "quick" })).json()).toMatchObject({ classes: allowed });
  expect(await (await put(admin, { profile: "standard" })).json()).toMatchObject({
    profile: "standard",
    classes: PROFILE_MODES.standard,
  });
});

test("invalid bodies are refused: unknown profile, missing kind, a fixed kind, an unknown mode", async () => {
  const admin = await login("approval-classes-invalid");
  for (const body of [
    { profile: "anything" },
    { classes: { subkit_changes: "allow" } },
    { classes: { ...PROFILE_MODES.quick, credentials: "allow" } },
    { classes: { ...PROFILE_MODES.quick, runs: "sometimes" } },
    { profile: "quick", classes: PROFILE_MODES.quick },
  ])
    expect((await put(admin, body)).status).toBe(400);
  expect(await (await get(admin)).json()).toMatchObject({ profile: "standard" });
});

test("members can neither read nor change the workspace kinds", async () => {
  const member = await login("approval-classes-member");
  await ctx.db
    .update(users)
    .set({ role_id: await builtinRoleId(ctx.db, "member") })
    .where(eq(users.id, member.payload.user_id));
  expect((await get(member)).status).toBe(403);
  expect((await put(member, { profile: "quick" })).status).toBe(403);
});
