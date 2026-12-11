import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { auditLog, connectors, users } from "../../db/schema/index.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import {
  browserHeaders,
  ctx,
  login,
  setupBrowserMemberships,
} from "../tests/memberships-fixtures.ts";

setupBrowserMemberships();
test("browser admins edit only their own tenant, adopt deliberately, and detect concurrent changes", async () => {
  const admin = await login("external-rules-owner");
  const other = await login("external-rules-other");
  const endpoint = `${ctx.baseUrl}/v1/workspace/approval-rules`;
  const get = (session: typeof admin) => fetch(endpoint, { headers: browserHeaders(session) });
  const put = (session: typeof admin, body: unknown) =>
    fetch(endpoint, {
      method: "PUT",
      headers: browserHeaders(session),
      body: JSON.stringify(body),
    });
  const [connector] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id: admin.payload.tenant_id,
      slug: "responses",
      display_name: "Responses",
      driver: "http",
      base_url: "https://api.example.test",
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  expect((await get(admin)).status).toBe(200);
  const body = {
    expected_tenant_id: admin.payload.tenant_id,
    revision: 0,
    rules: [
      {
        area: "http",
        connector_id: connector.id,
        operation: "POST https://api.example.test/v1/responses",
        mode: "allow",
      },
    ],
    adopt: [connector.id],
  };
  expect((await put(other, body)).status).toBe(409);
  expect((await put(other, { ...body, expected_tenant_id: other.payload.tenant_id })).status).toBe(
    422,
  );
  const saved = await put(admin, body);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ revision: 1, rules: body.rules });
  expect((await put(admin, body)).status).toBe(409);
  expect(await (await get(other)).json()).toMatchObject({ revision: 0, rules: [] });
});

test("a path relative to the chosen connector is saved as its full URL", async () => {
  const admin = await login("external-rules-relative");
  const endpoint = `${ctx.baseUrl}/v1/workspace/approval-rules`;
  const [connector] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id: admin.payload.tenant_id,
      slug: "notes",
      display_name: "Notes",
      driver: "http",
      base_url: "https://notes.example.test/api",
    })
    .returning();
  if (!connector) throw new Error("missing connector");
  const rule = (operation: string) => ({
    expected_tenant_id: admin.payload.tenant_id,
    revision: 0,
    rules: [{ area: "http", connector_id: connector.id, operation, mode: "allow" }],
    adopt: [],
  });
  const put = (body: unknown) =>
    fetch(endpoint, {
      method: "PUT",
      headers: browserHeaders(admin),
      body: JSON.stringify(body),
    });

  expect((await put(rule("POST https://elsewhere.example.test/notes"))).status).toBe(422);
  const saved = await put(rule("POST /notes"));

  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({
    revision: 1,
    rules: [{ operation: "POST https://notes.example.test/api/notes", mode: "allow" }],
  });
});

test("Egress and operational rows survive administrator round trips independently", async () => {
  const admin = await login("egress-rules-owner");
  const endpoint = `${ctx.baseUrl}/v1/workspace/approval-rules`;
  const rules = [
    { area: "workspace", connector_id: null, operation: null, mode: "ask" },
    { class: "egress", area: "workspace", connector_id: null, operation: null, mode: "allow" },
  ];
  const response = await fetch(endpoint, {
    method: "PUT",
    headers: browserHeaders(admin),
    body: JSON.stringify({
      expected_tenant_id: admin.payload.tenant_id,
      revision: 0,
      rules,
      adopt: [],
    }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ rules });
  const read = await fetch(endpoint, { headers: browserHeaders(admin) });
  expect(await read.json()).toMatchObject({ rules });
  const audit = await ctx.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.tenant_id, admin.payload.tenant_id));
  expect(
    audit.some(
      (entry) =>
        entry.actor_id === admin.payload.user_id &&
        JSON.stringify(entry.after).includes('"class":"egress"'),
    ),
  ).toBe(true);
  await ctx.db
    .update(users)
    .set({ role_id: await builtinRoleId(ctx.db, "member") })
    .where(eq(users.id, admin.payload.user_id));
  const denied = await fetch(endpoint, {
    method: "PUT",
    headers: browserHeaders(admin),
    body: JSON.stringify({
      expected_tenant_id: admin.payload.tenant_id,
      revision: 1,
      rules: [],
      adopt: [],
    }),
  });
  expect(denied.status).toBe(403);
});
