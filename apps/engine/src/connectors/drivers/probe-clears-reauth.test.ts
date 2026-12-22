import { afterAll, beforeAll, expect, test } from "bun:test";
import type { IncomingMessage, ServerResponse } from "node:http";
import { eq } from "drizzle-orm";
import { upsertCredential } from "../../credentials/service.ts";
import { connectors } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createMockServer, jsonResponse, type MockServer } from "../../test-helpers/mock-http.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { markConnectorNeedsReauth } from "../reauth.ts";
import { createConnector, getConnector } from "../service.ts";
import type { ConnectorView } from "../types.ts";
import { probeConnector } from "./index.ts";

let ctx: TestDb;
let tenantId: string;
let mock: MockServer;
let probeStatus = 200;

beforeAll(async () => {
  ctx = await createTestDb("probe-clears-reauth");
  const tenant = await seedTenant(ctx.db, {
    slug: "probe-clears-reauth",
    display_name: "Probe clears reauth",
  });
  tenantId = tenant.id;
  mock = await createMockServer((_req: IncomingMessage, res: ServerResponse) => {
    jsonResponse(res, probeStatus, probeStatus === 200 ? { ok: true } : { error: "nope" });
  });
});

afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
});

async function seedFlaggedConnector(name: string): Promise<ConnectorView> {
  const created = await createConnector(
    {
      tenant_id: tenantId,
      input: {
        name,
        driver: "http",
        environment: "dev",
        base_url: mock.baseUrl,
        auth_type: "bearer",
        config: {},
      },
      actor_id: null,
    },
    ctx.db,
  );
  await upsertCredential(
    {
      tenant_id: tenantId,
      connector_id: created.id,
      environment: "dev",
      mode: "bearer",
      value: { mode: "bearer", token: "stored-token" },
      actor_id: null,
    },
    ctx.db,
  );
  const { transitioned } = await markConnectorNeedsReauth(
    ctx.db,
    tenantId,
    created.id,
    "seeded for this test",
  );
  expect(transitioned).toBe(true);
  const fresh = await getConnector(tenantId, created.id, ctx.db);
  if (!fresh) throw new Error("connector vanished after seeding");
  expect(fresh.needs_reauth).toBe(true);
  return fresh;
}

async function readFlag(connector_id: string): Promise<boolean> {
  const [row] = await ctx.db
    .select({ needs_reauth: connectors.needs_reauth })
    .from(connectors)
    .where(eq(connectors.id, connector_id));
  if (!row) throw new Error("connector row missing");
  return row.needs_reauth;
}

test("a successful probe clears needs_reauth on the persisted connector", async () => {
  probeStatus = 200;
  const connector = await seedFlaggedConnector("clears-on-success");
  const result = await probeConnector({ db: ctx.db, tenant_id: tenantId, connector });
  expect(result.ok).toBe(true);
  expect(await readFlag(connector.id)).toBe(false);
});

test("a rejected probe leaves the flag standing — it is not proof the credential is live", async () => {
  probeStatus = 401;
  const connector = await seedFlaggedConnector("keeps-on-failure");
  const result = await probeConnector({ db: ctx.db, tenant_id: tenantId, connector });
  expect(result.ok).toBe(false);
  expect(await readFlag(connector.id)).toBe(true);
});

test("a fallback probe answered 404 or 421 leaves the flag standing", async () => {
  for (const status of [404, 421]) {
    probeStatus = status;
    const connector = await seedFlaggedConnector(`keeps-on-${status}`);
    const result = await probeConnector({ db: ctx.db, tenant_id: tenantId, connector });
    expect(result.ok).toBe(true);
    expect(result.warning_only).toBe(true);
    expect(await readFlag(connector.id)).toBe(true);
  }
});

test("a draft probe with a supplied credential never clears the persisted flag", async () => {
  probeStatus = 200;
  const connector = await seedFlaggedConnector("keeps-on-override");
  const result = await probeConnector({
    db: ctx.db,
    tenant_id: tenantId,
    connector,
    credential_override: { mode: "bearer", token: "supplied-by-caller" },
  });
  expect(result.ok).toBe(true);
  expect(await readFlag(connector.id)).toBe(true);
});
