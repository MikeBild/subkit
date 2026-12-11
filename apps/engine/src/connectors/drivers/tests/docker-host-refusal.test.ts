import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../../db/tests/setup.ts";
import { withSelfHostedDriverFetchForTests } from "../../../test-helpers/driver-fetch.ts";
import { createMockServer, type MockServer } from "../../../test-helpers/mock-http.ts";
import { seedTenant } from "../../../test-helpers/seed.ts";
import { isAvailabilityFailureFromError } from "../../availability.ts";
import { executeConnectorHttpRequest, probeHttpConnector } from "../http.ts";
import { httpDriverCoreFixtures } from "./http-driver-core-fixtures.ts";

let ctx: TestDb;
let tenantId: string;
let mock: MockServer;
let refusedPort: string;
beforeAll(async () => {
  ctx = await createTestDb("docker-host-refusal");
  tenantId = (await seedTenant(ctx.db, { slug: "docker-host-refusal" })).id;
  mock = await createMockServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end('{"ok":true}');
  });
  const closed = await createMockServer((_req, res) => res.end());
  refusedPort = new URL(closed.baseUrl).port;
  await closed.close();
});
afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
});
const { makeConnector } = httpDriverCoreFixtures({
  get tenantId() {
    return tenantId;
  },
  get mock() {
    return mock;
  },
  get ctx() {
    return ctx;
  },
});
// Keep the real socket transport; map only the Docker hostname to this job's local fixture.
const localFetch = Object.assign(
  (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    url.hostname = "127.0.0.1";
    return fetch(url, init);
  },
  { preconnect: () => {} },
);

test("bug #1357: probe and call identify the refused Docker destination without private URL data", async () => {
  const connector = await makeConnector({
    auth_type: "none",
    base_url: `http://host.docker.internal:${refusedPort}/private-path?secret=query-token`,
    config: { probe_endpoint: { method: "GET", path: "/private-probe?secret=probe-token" } },
  });
  await withSelfHostedDriverFetchForTests(localFetch, async () => {
    const probe = await probeHttpConnector({ db: ctx.db, tenant_id: tenantId, connector });
    expect(probe.ok).toBe(false);
    expect(probe.warning_only).toBe(false);
    expect(probe.detail).toBe(`connect ECONNREFUSED host.docker.internal:${refusedPort}`);
    const error = await executeConnectorHttpRequest({
      db: ctx.db,
      tenant_id: tenantId,
      connector,
      method: "GET",
      path_or_url: "/private-call?secret=call-token",
      headers: { Authorization: "Bearer credential-token" },
    }).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      `connect ECONNREFUSED host.docker.internal:${refusedPort}`,
    );
    expect(isAvailabilityFailureFromError(error)).toBe(true);
    expect((error as { code: string }).code).toBe("ECONNREFUSED");
  });
});

test("reachable Docker host still succeeds for probe and call", async () => {
  const connector = await makeConnector({
    auth_type: "none",
    base_url: `http://host.docker.internal:${new URL(mock.baseUrl).port}`,
  });
  await withSelfHostedDriverFetchForTests(localFetch, async () => {
    expect((await probeHttpConnector({ db: ctx.db, tenant_id: tenantId, connector })).ok).toBe(
      true,
    );
    const call = await executeConnectorHttpRequest({
      db: ctx.db,
      tenant_id: tenantId,
      connector,
      method: "GET",
      path_or_url: "/",
    });
    expect(call.status).toBe(200);
    expect(call.body).toEqual({ ok: true });
  });
});

test("unrelated Docker transport errors retain their message and identity", async () => {
  const connector = await makeConnector({
    auth_type: "none",
    base_url: "http://host.docker.internal:8931",
  });
  const failure = Object.assign(new Error("certificate has expired"), { code: "CERT_HAS_EXPIRED" });
  const failingFetch = Object.assign(
    async () => {
      throw failure;
    },
    { preconnect: () => {} },
  );
  await withSelfHostedDriverFetchForTests(failingFetch, async () => {
    const probe = await probeHttpConnector({ db: ctx.db, tenant_id: tenantId, connector });
    expect(probe.detail).toBe("certificate has expired");
    await expect(
      executeConnectorHttpRequest({
        db: ctx.db,
        tenant_id: tenantId,
        connector,
        method: "GET",
        path_or_url: "/",
      }),
    ).rejects.toBe(failure);
  });
});
