import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectors, tenants } from "../../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { resolveStringPlaceholders } from "../resolver.ts";

let ctx: TestDb;

beforeAll(async () => {
  ctx = await createTestDb("resolver_probe");
});

afterAll(async () => {
  await ctx.cleanup();
});

test("the connection test path is not readable, so it can never steer a request", async () => {
  const [tenant] = await ctx.db
    .insert(tenants)
    .values({ slug: "probe", display_name: "probe" })
    .returning();
  if (!tenant) throw new Error("missing tenant fixture");
  await ctx.db.insert(connectors).values({
    tenant_id: tenant.id,
    slug: "probed",
    display_name: "probed",
    driver: "http",
    config: { timeout_ms: 5, probe_endpoint: { method: "GET", path: "/me" } },
  });
  const read = (path: string) =>
    resolveStringPlaceholders(`\${connector.probed.config.${path}}`, {
      tenant_id: tenant.id,
      environment: "dev",
      db: ctx.db,
    });
  expect((await read("timeout_ms")).unresolved).toEqual([]);
  const probe = await read("probe_endpoint.path");
  expect(probe.unresolved[0]).toMatchObject({ code: "key_not_found" });
  expect(probe.value).not.toContain("/me");
});
