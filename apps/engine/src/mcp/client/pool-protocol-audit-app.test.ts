import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { auditLog, connectors } from "../../db/schema/index.ts";
import {
  __resetMcpClientPoolForTests,
  __setMcpPoolFactoriesForTests,
  connectServerById,
  getRemoteMcpTask,
  getTenantMcpTools,
  readBoundMcpAppResource,
  updateRemoteMcpTask,
} from "./pool.ts";
import { ctx, fakeClient, invoke, serverId, state, tenantId } from "./pool-protocol-fixtures.ts";
import { getMcpConnector, recordMcpHandshakeState } from "./registry.ts";
import { reconcileManifestHash } from "./schema-drift.ts";

describe("MCP audit actor attribution", () => {
  test("manifest drift preserves authenticated user and system-account actor types", async () => {
    const row = await getMcpConnector(ctx.db, tenantId, serverId);
    if (!row) throw new Error("test MCP connector was not found");
    const cases = [
      {
        actor_id: "00000000-0000-4000-8000-000000000126",
        actor_type: "user" as const,
      },
      {
        actor_id: "00000000-0000-4000-8000-000000000127",
        actor_type: "system_account" as const,
      },
    ];

    for (const [index, actor] of cases.entries()) {
      const previous_hash = `v2:${String(index + 1).repeat(64)}`;
      const observed_hash = `v2:${String(index + 3).repeat(64)}`;
      await recordMcpHandshakeState(ctx.db, row, previous_hash);
      await reconcileManifestHash({
        db: ctx.db,
        tenant_id: tenantId,
        connector_id: serverId,
        connector_slug: "protofix",
        observed_hash,
        observed_tool_count: 1,
        auditCtx: { ...actor, request_source: "mcp", executor: ctx.db },
      });

      const [entry] = await ctx.db
        .select({
          actor_type: auditLog.actor_type,
          actor_id: auditLog.actor_id,
        })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.tenant_id, tenantId),
            eq(auditLog.action, "connector.mcp_manifest_drift"),
            eq(auditLog.resource_id, serverId),
            eq(auditLog.actor_id, actor.actor_id),
          ),
        )
        .orderBy(desc(auditLog.ts));

      expect(entry).toMatchObject(actor);
    }
  });

  test("invoke-first connections attribute both the handshake and tool call", async () => {
    const actorId = "00000000-0000-4000-8000-000000000123";
    await invoke({ actor_id: actorId, actor_type: "system_account" });

    const rows = await ctx.db
      .select({
        action: auditLog.action,
        actor_type: auditLog.actor_type,
        actor_id: auditLog.actor_id,
      })
      .from(auditLog)
      .where(and(eq(auditLog.tenant_id, tenantId), eq(auditLog.resource_id, serverId)));
    const handshake = rows.find(
      (row) => row.action === "connector.mcp_handshake_ok" && row.actor_id === actorId,
    );
    const call = rows.find(
      (row) => row.action === "mcp_external_tool.invoked" && row.actor_id === actorId,
    );

    expect(handshake).toMatchObject({
      actor_type: "system_account",
      actor_id: actorId,
    });
    expect(call).toMatchObject({
      actor_type: "system_account",
      actor_id: actorId,
    });
  });

  test("the chat palette's initial pool connection carries its authenticated principal", async () => {
    const actorId = "00000000-0000-4000-8000-000000000124";
    const tools = await getTenantMcpTools(ctx.db, tenantId, {
      environment: "prod",
      requestSource: "chat",
      actor_id: actorId,
      actor_type: "user",
    });

    expect(tools).toHaveLength(1);
    const [handshake] = await ctx.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenantId),
          eq(auditLog.action, "connector.mcp_handshake_ok"),
          eq(auditLog.resource_id, serverId),
          eq(auditLog.actor_id, actorId),
        ),
      );
    expect(handshake).toMatchObject({ actor_type: "user", actor_id: actorId });
  });

  test("background pool connections remain system/null", async () => {
    await getTenantMcpTools(ctx.db, tenantId, { environment: "prod" });
    const [handshake] = await ctx.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenantId),
          eq(auditLog.action, "connector.mcp_handshake_ok"),
          eq(auditLog.resource_id, serverId),
        ),
      )
      .orderBy(desc(auditLog.ts));
    expect(handshake).toMatchObject({ actor_type: "system", actor_id: null });
  });

  test("authenticated connector inspection attributes its initial handshake", async () => {
    const actorId = "00000000-0000-4000-8000-000000000125";
    const result = await connectServerById(ctx.db, tenantId, serverId, {
      environment: "prod",
      requestSource: "api",
      actor_id: actorId,
      actor_type: "user",
    });
    expect(result.ok).toBe(true);

    const [handshake] = await ctx.db
      .select({ actor_type: auditLog.actor_type, actor_id: auditLog.actor_id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenantId),
          eq(auditLog.action, "connector.mcp_handshake_ok"),
          eq(auditLog.resource_id, serverId),
          eq(auditLog.actor_id, actorId),
        ),
      );
    expect(handshake).toMatchObject({ actor_type: "user", actor_id: actorId });
  });
});

describe("external MCP App resources", () => {
  test("requires an explicit connector/tool binding and validates the returned document", async () => {
    const html = "<main>trusted only by sandbox</main>";
    const sha256 = `sha256:${createHash("sha256").update(html).digest("hex")}`;
    state.pages = [
      {
        tools: [
          {
            name: "search",
            description: "finds things",
            inputSchema: { type: "object", properties: {} },
            annotations: { readOnlyHint: true },
            _meta: { ui: { resourceUri: "ui://remote/search" } },
          },
        ],
      },
    ];
    await ctx.db
      .update(connectors)
      .set({
        config: {
          mcp: {
            transport: "http",
            auth: { kind: "none" },
            apps: {
              enabled: true,
              bindings: [{ tool: "search", resource_uri: "ui://remote/search", sha256 }],
            },
          },
        },
      })
      .where(eq(connectors.id, serverId));
    __setMcpPoolFactoriesForTests({
      lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
      makeClient: () => ({
        ...fakeClient,
        async readResource() {
          return {
            contents: [
              {
                uri: "ui://remote/search",
                mimeType: "text/html",
                text: html,
              },
            ],
          };
        },
      }),
    });
    const app = await readBoundMcpAppResource({
      db: ctx.db,
      tenant_id: tenantId,
      connector_id: serverId,
      actor_id: null,
      tool: "search",
      resource_uri: "ui://remote/search",
      environment: "prod",
    });
    expect(app).toEqual({
      uri: "ui://remote/search",
      mime_type: "text/html",
      html,
    });
    await expect(
      readBoundMcpAppResource({
        db: ctx.db,
        tenant_id: tenantId,
        connector_id: serverId,
        actor_id: null,
        tool: "search",
        resource_uri: "ui://remote/unapproved",
      }),
    ).rejects.toThrow("not approved");

    __resetMcpClientPoolForTests();
    __setMcpPoolFactoriesForTests({
      lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
      makeClient: () => ({
        ...fakeClient,
        async readResource() {
          return {
            contents: [
              {
                uri: "ui://remote/search",
                mimeType: "image/svg+xml",
                text: html,
              },
            ],
          };
        },
      }),
    });
    await expect(
      readBoundMcpAppResource({
        db: ctx.db,
        tenant_id: tenantId,
        connector_id: serverId,
        actor_id: null,
        tool: "search",
      }),
    ).rejects.toThrow("unsupported MIME");

    const oversized = "x".repeat(512 * 1024 + 1);
    await ctx.db
      .update(connectors)
      .set({
        config: {
          mcp: {
            transport: "http",
            auth: { kind: "none" },
            apps: {
              enabled: true,
              bindings: [
                {
                  tool: "search",
                  resource_uri: "ui://remote/search",
                  sha256: `sha256:${createHash("sha256").update(oversized).digest("hex")}`,
                },
              ],
            },
          },
        },
      })
      .where(eq(connectors.id, serverId));
    __resetMcpClientPoolForTests();
    __setMcpPoolFactoriesForTests({
      lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
      makeClient: () => ({
        ...fakeClient,
        async readResource() {
          return {
            contents: [
              {
                uri: "ui://remote/search",
                mimeType: "text/html",
                text: oversized,
              },
            ],
          };
        },
      }),
    });
    await expect(
      readBoundMcpAppResource({
        db: ctx.db,
        tenant_id: tenantId,
        connector_id: serverId,
        actor_id: null,
        tool: "search",
      }),
    ).rejects.toThrow("size limit");

    state.pages = [
      {
        tools: [
          {
            name: "search",
            description: "finds things",
            inputSchema: { type: "object", properties: {} },
            _meta: {
              ui: { resourceUri: "ui://remote/search" },
              "ui/resourceUri": "ui://remote/other",
            },
          },
        ],
      },
    ];
    __resetMcpClientPoolForTests();
    await expect(
      readBoundMcpAppResource({
        db: ctx.db,
        tenant_id: tenantId,
        connector_id: serverId,
        actor_id: null,
        tool: "search",
      }),
    ).rejects.toThrow("live tool declaration");
  });
});

describe("external task updates", () => {
  test("task polling and submission use the session for their credential environment", async () => {
    let created = 0;
    const requestClients: number[] = [];
    __setMcpPoolFactoriesForTests({
      lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
      makeClient: () => {
        const id = ++created;
        return {
          ...fakeClient,
          async request() {
            requestClients.push(id);
            return { status: "working" };
          },
        };
      },
    });

    await getTenantMcpTools(ctx.db, tenantId, { environment: "dev" });
    await getRemoteMcpTask({
      db: ctx.db,
      tenant_id: tenantId,
      connector_id: serverId,
      task_id: "remote-task-environment",
      environment: "prod",
    });
    await updateRemoteMcpTask({
      db: ctx.db,
      tenant_id: tenantId,
      connector_id: serverId,
      task_id: "remote-task-environment",
      environment: "prod",
      input: { question: { values: { answer: "yes" } } },
    });

    expect(created).toBe(2);
    expect(requestClients).toEqual([2, 2]);
  });

  test("uses the MCP tasks/update inputResponses wire field", async () => {
    let request: unknown;
    __setMcpPoolFactoriesForTests({
      lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
      makeClient: () => ({
        ...fakeClient,
        async request(value) {
          request = value;
          return { status: "working" };
        },
      }),
    });
    await updateRemoteMcpTask({
      db: ctx.db,
      tenant_id: tenantId,
      connector_id: serverId,
      task_id: "remote-task-1",
      input: { "question-1": { values: { answer: "yes" } } },
    });
    expect(request).toEqual({
      method: "tasks/update",
      params: {
        taskId: "remote-task-1",
        inputResponses: { "question-1": { values: { answer: "yes" } } },
      },
    });
  });
});
