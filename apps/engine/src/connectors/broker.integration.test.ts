import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test";
import { eq } from "drizzle-orm";
import { setConfigKey } from "../config/loader.ts";
import { cloudBrokerInstances, connectors, tenants, vaultItems } from "../db/schema/index.ts";
import { createTestDb, TEST_DB_HOOK_TIMEOUT, type TestDb } from "../db/tests/setup.ts";
import { createApp } from "../http/server.ts";
import { startBootstrapTestRuntime } from "../test-helpers/bootstrap-runtime.ts";
import {
  consumeBrokerDeliveryFromCloud,
  decryptBrokerDelivery,
  importBrokerDeliveryToConnector,
  readBrokerDeliveryStatus,
  readBrokerInstance,
  refreshBrokerOAuth,
  registerBrokerInstance,
  revokeBrokerInstance,
  startBrokerOAuth,
} from "./broker.ts";
import type { CloudBrokerProvider } from "./cloud-broker-providers.ts";
import {
  type CloudBrokerError,
  completeBrokerDelivery,
  consumeBrokerDelivery,
  reserveBrokerOAuthStart,
} from "./persistence/cloud-broker.ts";

setDefaultTimeout(TEST_DB_HOOK_TIMEOUT);

let db: TestDb;
let stopRuntime: () => Promise<void>;
let tenant_id: string;
let connector_id: string;
let instance_id: string;

beforeAll(async () => {
  db = await createTestDb("cloud_broker_e2e");
  stopRuntime = await startBootstrapTestRuntime(db);
  const [tenant] = await db.db
    .insert(tenants)
    .values({ slug: "broker-e2e", display_name: "Broker E2E" })
    .returning();
  tenant_id = tenant!.id;
  const [connector] = await db.db
    .insert(connectors)
    .values({
      tenant_id,
      slug: "github-broker",
      display_name: "GitHub via broker",
      driver: "http",
      environment: "dev",
      auth_type: "oauth2",
      base_url: "https://example.test",
      config: {},
    })
    .returning();
  connector_id = connector!.id;
  const registered = await registerBrokerInstance({
    db: db.db,
    broker_url: "https://broker.example.test",
    fetcher: async () => Response.json({ instance_id: "7d606fc4-d37c-4c6b-8e72-8cd3b1c264dd" }),
  });
  instance_id = registered.instance_id;
  const engine = await readBrokerInstance(db.db);
  await db.db.insert(cloudBrokerInstances).values({
    id: instance_id,
    signing_public_key: engine!.public_key,
    transport_public_key: engine!.transport_public_key,
  });
});

afterAll(async () => {
  if (stopRuntime) await stopRuntime();
  if (db) await db.cleanup();
});

afterEach(async () => {
  await setConfigKey("auth.hosted.enabled", false, { force: true });
});

describe("cloud broker delivery", () => {
  test("returns from the hosted HTTP callback to the self-hosted connector vault", async () => {
    await setConfigKey("auth.hosted.enabled", true, { force: true });
    await setConfigKey("server.hosted_rate_limit.peer_per_minute", 1000);
    await setConfigKey("server.hosted_rate_limit.global_per_minute", 1000);
    await setConfigKey("server.hosted_rate_limit.principal_per_minute", 1000);
    const provider: CloudBrokerProvider = {
      authorizationUrl: async ({ state }) =>
        `https://provider.example.test/authorize?state=${state}`,
      exchangeCode: async ({ code }) => ({
        access_token: `access-${code}`,
        refresh_token: `refresh-${code}`,
      }),
      refreshToken: async ({ refresh_token }) => ({
        access_token: `refreshed-${refresh_token}`,
        refresh_token: `rotated-${refresh_token}`,
        expires_in: 3600,
      }),
    };
    const cloud = createApp({ db: db.db, cloudBrokerProviders: { github: provider } });
    const fetcher = async (url: string, init: RequestInit) => cloud.fetch(new Request(url, init));
    const registered = await registerBrokerInstance({
      db: db.db,
      broker_url: "https://cloud.example.test",
      fetcher,
    });
    await expect(startBrokerOAuth({ db: db.db, provider: "slack", fetcher })).rejects.toThrow();
    const started = await startBrokerOAuth({ db: db.db, provider: "github", fetcher });
    expect(started.authorization_url).toContain("provider.example.test");
    await expect(
      readBrokerDeliveryStatus({
        db: db.db,
        provider: "github",
        delivery_id: started.state,
        fetcher,
      }),
    ).resolves.toEqual({ status: "pending" });
    const callback = await cloud.request(
      `https://cloud.example.test/v1/cloud-broker/oauth/callback?state=${started.state}&code=fake-code`,
    );
    expect(callback.status).toBe(200);
    await expect(
      readBrokerDeliveryStatus({
        db: db.db,
        provider: "github",
        delivery_id: started.state,
        fetcher,
      }),
    ).resolves.toEqual({ status: "ready" });
    await expect(
      consumeBrokerDeliveryFromCloud({
        db: db.db,
        provider: "slack",
        delivery_id: started.state,
        fetcher,
      }),
    ).rejects.toThrow();
    const envelope = await consumeBrokerDeliveryFromCloud({
      db: db.db,
      provider: "github",
      delivery_id: started.state,
      fetcher,
    });
    const imported = await importBrokerDeliveryToConnector({
      db: db.db,
      raw: envelope,
      tenant_id,
      connector_id,
      environment: "dev",
      actor_id: null,
    });
    expect(imported.provider).toBe("github");
    const [credential] = await db.db
      .select({ fields: vaultItems.fields })
      .from(vaultItems)
      .where(eq(vaultItems.id, imported.credential_id));
    expect(credential?.fields).toMatchObject({ broker_provider: "github" });
    await expect(
      refreshBrokerOAuth({
        db: db.db,
        provider: "github",
        refresh_token: "refresh-fake-code",
        fetcher,
      }),
    ).resolves.toMatchObject({
      access_token: "refreshed-refresh-fake-code",
      refresh_token: "rotated-refresh-fake-code",
    });
    expect(registered.instance_id).toMatch(/^[-0-9a-f]{36}$/);
  });

  test("imports a one-time envelope into the tenant connector vault", async () => {
    await registerBrokerInstance({
      db: db.db,
      broker_url: "https://broker.example.test",
      fetcher: async () => Response.json({ instance_id }),
    });
    const engine = await readBrokerInstance(db.db);
    await db.db
      .update(cloudBrokerInstances)
      .set({
        signing_public_key: engine!.public_key,
        transport_public_key: engine!.transport_public_key,
      })
      .where(eq(cloudBrokerInstances.id, instance_id));
    const reservation = await reserveBrokerOAuthStart({
      db: db.db,
      instance_id,
      provider: "github",
      nonce: "nonce-for-e2e-delivery",
    });
    await expect(
      consumeBrokerDelivery({
        provider: "github",
        db: db.db,
        instance_id,
        delivery_id: reservation.delivery_id,
      }),
    ).rejects.toMatchObject({ code: "expired" });
    await completeBrokerDelivery({
      db: db.db,
      delivery_id: reservation.delivery_id,
      exchangeCode: async () => ({
        access_token: "e2e-access-canary",
        refresh_token: "e2e-refresh-canary",
      }),
    });
    await expect(
      completeBrokerDelivery({
        db: db.db,
        delivery_id: reservation.delivery_id,
        exchangeCode: async () => {
          throw new Error("unexpected second exchange");
        },
      }),
    ).rejects.toMatchObject({ code: "replay" });
    const envelope = await consumeBrokerDelivery({
      provider: "github",
      db: db.db,
      instance_id,
      delivery_id: reservation.delivery_id,
    });
    expect(JSON.stringify(envelope)).not.toContain("e2e-access-canary");
    const stored = await importBrokerDeliveryToConnector({
      db: db.db,
      raw: envelope,
      tenant_id,
      connector_id,
      environment: "dev",
      actor_id: null,
    });
    expect(stored.provider).toBe("github");
    await expect(
      consumeBrokerDelivery({
        provider: "github",
        db: db.db,
        instance_id,
        delivery_id: reservation.delivery_id,
      }),
    ).rejects.toMatchObject({ code: "expired" } satisfies Partial<CloudBrokerError>);
    const decoded = await decryptBrokerDelivery(db.db, envelope);
    expect(decoded.token.access_token).toBe("e2e-access-canary");
  });

  test("refuses a foreign instance and repeated start nonce", async () => {
    const reservation = await reserveBrokerOAuthStart({
      db: db.db,
      instance_id,
      provider: "slack",
      nonce: "replay-and-foreign-instance",
    });
    await expect(
      reserveBrokerOAuthStart({
        db: db.db,
        instance_id,
        provider: "slack",
        nonce: "replay-and-foreign-instance",
      }),
    ).rejects.toMatchObject({ code: "replay" } satisfies Partial<CloudBrokerError>);
    await expect(
      consumeBrokerDelivery({
        provider: "slack",
        db: db.db,
        instance_id: "00000000-0000-0000-0000-000000000000",
        delivery_id: reservation.delivery_id,
      }),
    ).rejects.toMatchObject({ code: "expired" } satisfies Partial<CloudBrokerError>);
  });

  test("rate-limits each registered instance and revocation blocks outstanding deliveries", async () => {
    await setConfigKey("auth.hosted.enabled", true, { force: true });
    await setConfigKey("server.hosted_rate_limit.peer_per_minute", 1_000);
    await setConfigKey("server.hosted_rate_limit.global_per_minute", 1_000);
    await setConfigKey("server.hosted_rate_limit.principal_per_minute", 1);
    let authorizations = 0;
    const provider: CloudBrokerProvider = {
      authorizationUrl: async ({ state }) => {
        authorizations += 1;
        return `https://provider.example.test/authorize?state=${state}`;
      },
      exchangeCode: async () => ({ access_token: "access-revocation-canary" }),
    };
    const cloud = createApp({ db: db.db, cloudBrokerProviders: { github: provider } });
    const fetcher = async (url: string, init: RequestInit) => cloud.fetch(new Request(url, init));
    const registered = await registerBrokerInstance({
      db: db.db,
      broker_url: "https://cloud.example.test",
      fetcher,
    });
    const first = await startBrokerOAuth({ db: db.db, provider: "github", fetcher });
    await expect(startBrokerOAuth({ db: db.db, provider: "github", fetcher })).rejects.toThrow(
      "cloud broker registration failed",
    );
    expect(authorizations).toBe(1);
    await db.db
      .update(cloudBrokerInstances)
      .set({ revoked_at: null })
      .where(eq(cloudBrokerInstances.id, registered.instance_id));
    await cloud.request(
      `https://cloud.example.test/v1/cloud-broker/oauth/callback?state=${first.state}&code=canary-code`,
    );
    await revokeBrokerInstance({ db: db.db, fetcher });
    expect(await readBrokerInstance(db.db)).toBeNull();
    await expect(
      consumeBrokerDelivery({
        db: db.db,
        instance_id: registered.instance_id,
        provider: "github",
        delivery_id: first.state,
      }),
    ).rejects.toMatchObject({ code: "expired" } satisfies Partial<CloudBrokerError>);
  });
});
