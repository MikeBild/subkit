import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, isNull } from "drizzle-orm";
import { UNDESCRIBED_METADATA } from "../../api/catalog-metadata.ts";
import { closeDb } from "../../db/client.ts";
import { auditLog } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import {
  __resetMcpClientPoolForTests,
  __setMcpPoolFactoriesForTests,
  type McpClientLike,
} from "../../mcp/client/pool.ts";
import { seedMcpConnector } from "../../mcp/client/test-fixtures.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { setConnectorEnabled } from "../service.ts";
import type { ConnectorView } from "../types.ts";
import { probeMcpConnector } from "./mcp.ts";

const REFUSING_HOSTS = new Set<string>();

function makeFakeClient(url: string): McpClientLike {
  return {
    async connect() {
      if (REFUSING_HOSTS.has(new URL(url).host)) {
        throw new Error("401 Unauthorized from the remote");
      }
    },
    async listTools() {
      return {
        tools: [
          { name: "search", description: "search", inputSchema: { type: "object" } },
          { name: "fetch", description: "fetch", inputSchema: { type: "object" } },
        ],
      };
    },
    async callTool() {
      return { content: [], isError: false };
    },
    async readResource() {
      return { contents: [] };
    },
    async getPrompt() {
      return { messages: [] };
    },
    async close() {},
  };
}

let ctx: TestDb;
let tenantId: string;
const _origDatabaseUrl = testEnv.DATABASE_URL;

function connectorView(p: {
  id: string;
  slug: string;
  base_url: string;
  config?: Record<string, unknown>;
  auth_type?: ConnectorView["auth_type"];
}): ConnectorView {
  return {
    id: p.id,
    tenant_id: tenantId,
    slug: p.slug,
    display_name: p.slug,
    ...UNDESCRIBED_METADATA,
    driver: "mcp",
    environment: "prod",
    auth_type: p.auth_type ?? "none",
    base_url: p.base_url,
    dsn: null,
    config: p.config ?? { mcp: { transport: "http" } },
    operator_quirks: {},
    template_slug: null,
    template_name: null,
    template_source: null,
    template_version: null,
    template_snapshot: null,
    self_description: {},
    created_at: new Date(0),
    updated_at: new Date(0),
    enabled: true,
    last_error: null,
    circuit_state: "closed",
    circuit_opened_at: null,
    circuit_failure_count: 0,
    circuit_threshold: 5,
    circuit_reset_ms: 300_000,
    needs_reauth: false,
    auth_failed_at: null,
    auth_failed_reason: null,
    health_state: "ok",
    health_reason: null,
    health_error_code: null,
    sunset_at: null,
    successor_uri: null,
  };
}

async function seedSession(slug: string, host: string): Promise<{ id: string; url: string }> {
  const url = `https://${host}.mcpprobetest.example.com/mcp`;
  const row = await seedMcpConnector(ctx.db, { tenant_id: tenantId, slug, transport: "http", url });
  return { id: row.id, url };
}

beforeAll(async () => {
  __setMcpPoolFactoriesForTests({
    lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
    makeClient: (row) => makeFakeClient(row.url),
  });
  ctx = await createTestDb("mcp-driver-probe");
  await closeDb();
  testEnv.DATABASE_URL = ctx.url;
  const t = await seedTenant(ctx.db, { slug: "t-mcp-probe", display_name: "MCP Probe Tenant" });
  tenantId = t.id;
}, 30_000);

afterAll(async () => {
  __setMcpPoolFactoriesForTests(null);
  __resetMcpClientPoolForTests();
  await closeDb();
  if (_origDatabaseUrl === undefined) delete testEnv.DATABASE_URL;
  else testEnv.DATABASE_URL = _origDatabaseUrl;
  await ctx.cleanup();
}, 30_000);

describe("probeMcpConnector", () => {
  test("a successful handshake reports the remote's tool count and no HTTP status", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probeok", "alpha");
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({ id: seeded.id, slug: "probeok", base_url: seeded.url }),
      requestSource: "api",
    });
    expect(res.ok).toBe(true);
    expect(res.detail).toContain("2 tool(s)");
    expect(res.status).toBeUndefined();
    expect(res.error_code).toBeUndefined();
    const [handshake] = await ctx.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenantId),
          eq(auditLog.action, "connector.mcp_handshake_ok"),
          eq(auditLog.resource_id, seeded.id),
          isNull(auditLog.actor_id),
        ),
      );
    expect(handshake).toMatchObject({ actor_type: "system", actor_id: null });
  });

  test("an authenticated connector probe attributes its handshake", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probeactor", "actor");
    const actorId = "00000000-0000-4000-8000-000000000126";
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({ id: seeded.id, slug: "probeactor", base_url: seeded.url }),
      requestSource: "api",
      actor_id: actorId,
      actor_type: "user",
    });
    expect(res.ok).toBe(true);
    const [handshake] = await ctx.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenantId),
          eq(auditLog.action, "connector.mcp_handshake_ok"),
          eq(auditLog.resource_id, seeded.id),
          eq(auditLog.actor_id, actorId),
        ),
      );
    expect(handshake).toMatchObject({ actor_type: "user", actor_id: actorId });
  });

  test("a refused handshake reports credential_invalid, not a generic failure", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probe401", "bravo");
    REFUSING_HOSTS.add(new URL(seeded.url).host);
    try {
      const res = await probeMcpConnector({
        db: ctx.db,
        tenant_id: tenantId,
        connector: connectorView({ id: seeded.id, slug: "probe401", base_url: seeded.url }),
        requestSource: "api",
      });
      expect(res.ok).toBe(false);
      expect(res.error_code).toBe("credential_invalid");
      expect(res.detail).toContain("401");
    } finally {
      REFUSING_HOSTS.delete(new URL(seeded.url).host);
    }
  });

  test("the failure detail carries no URL — probe output is operator-facing", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probredact", "charlie");
    REFUSING_HOSTS.add(new URL(seeded.url).host);
    try {
      const res = await probeMcpConnector({
        db: ctx.db,
        tenant_id: tenantId,
        connector: connectorView({ id: seeded.id, slug: "probredact", base_url: seeded.url }),
        requestSource: "api",
      });
      expect(res.detail ?? "").not.toContain("/mcp");
    } finally {
      REFUSING_HOSTS.delete(new URL(seeded.url).host);
    }
  });

  test("a disabled server is distinguished from a missing one", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probedis", "delta");
    await setConnectorEnabled(tenantId, seeded.id, false, null, ctx.db);
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({ id: seeded.id, slug: "probedis", base_url: seeded.url }),
      requestSource: "api",
    });
    expect(res.ok).toBe(false);
    expect(res.detail).toContain("disabled");
    expect(res.error_code).toBe("connector_disabled");

    const missing = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({
        id: "00000000-0000-0000-0000-0000000000aa",
        slug: "probemissing",
        base_url: "https://echo.mcpprobetest.example.com/mcp",
      }),
      requestSource: "api",
    });
    expect(missing.ok).toBe(false);
    expect(missing.error_code).toBe("remote_resource_not_found");
    expect(missing.detail).not.toContain("disabled");
  });

  test("a credential override authenticates a throwaway handshake", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probeover", "foxtrot");
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({
        id: seeded.id,
        slug: "probeover",
        base_url: seeded.url,
        auth_type: "bearer",
        config: { mcp: { transport: "http", auth: { kind: "bearer" } } },
      }),
      credential_override: { mode: "bearer", token: "probe-only" },
      requestSource: "api",
    });
    expect(res.ok).toBe(true);
    expect(res.detail).toContain("2 tool(s)");
  });

  test("a mismatched override is rejected before the handshake", async () => {
    const seeded = await seedSession("probeswrong", "foxtrot-wrong");
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({
        id: seeded.id,
        slug: "probeswrong",
        base_url: seeded.url,
        auth_type: "bearer",
        config: { mcp: { transport: "http", auth: { kind: "bearer" } } },
      }),
      credential_override: { mode: "basic", username: "u", password: "p" },
      requestSource: "api",
    });
    expect(res.ok).toBe(false);
    expect(res.error_code).toBe("credential_invalid");
    expect(res.detail).toContain("expected bearer credential");
  });

  test("an sse transport is probed like streamable HTTP", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probesse", "golf");
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({
        id: seeded.id,
        slug: "probesse",
        base_url: seeded.url,
        config: { mcp: { transport: "sse" } },
      }),
      requestSource: "api",
    });
    expect(res.ok).toBe(true);
    expect(res.detail).toContain("handshake ok");
  });

  test("a config the driver cannot read fails with the offending field named", async () => {
    __resetMcpClientPoolForTests();
    const seeded = await seedSession("probebad", "hotel");
    const res = await probeMcpConnector({
      db: ctx.db,
      tenant_id: tenantId,
      connector: connectorView({
        id: seeded.id,
        slug: "probebad",
        base_url: seeded.url,
        config: { mcp: { transport: "http", nonsense: true } },
      }),
      requestSource: "api",
    });
    expect(res.ok).toBe(false);
    expect(res.detail).toContain("nonsense");
  });
});
