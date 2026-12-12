import { afterAll, beforeAll, beforeEach } from "bun:test";
import { closeDb } from "../../db/client.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import {
  __resetMcpClientPoolForTests,
  __setMcpPoolFactoriesForTests,
  invokeRemoteTool,
  type McpClientLike,
  type ServerCapabilitiesLike,
} from "./pool.ts";
import { seedMcpConnector } from "./test-fixtures.ts";

interface FakeState {
  capabilities: ServerCapabilitiesLike | undefined;
  protocolVersion: string | null;
  pages: Array<{ tools: unknown[]; nextCursor?: string }>;
  callTool: () => Promise<Record<string, unknown>>;
  closes: number;
  listToolsCalls: number;
  readResourceCalls: number;
}

export let state: FakeState;

function freshState(): FakeState {
  return {
    capabilities: { tools: {} },
    protocolVersion: null,
    pages: [
      {
        tools: [
          {
            name: "search",
            description: "finds things",
            inputSchema: { type: "object", properties: {} },
            annotations: { readOnlyHint: true },
          },
        ],
      },
    ],
    callTool: async () => ({ content: [{ type: "text", text: "ok" }] }),
    closes: 0,
    listToolsCalls: 0,
    readResourceCalls: 0,
  };
}

export const fakeClient: McpClientLike = {
  async connect(transport) {
    if (state.protocolVersion !== null) transport.setProtocolVersion?.(state.protocolVersion);
  },
  async listTools(params) {
    const idx = params?.cursor !== undefined ? Number(params.cursor) : 0;
    state.listToolsCalls += 1;
    return state.pages[idx] ?? { tools: [] };
  },
  async callTool() {
    return state.callTool();
  },
  async readResource() {
    state.readResourceCalls += 1;
    return { contents: [{ uri: "f:///a", text: "res" }] };
  },
  async getPrompt() {
    return { messages: [] };
  },
  getServerCapabilities() {
    return state.capabilities;
  },
  getServerVersion() {
    return { name: "fake-remote", version: "9.9" };
  },
  getInstructions() {
    return "read the wiki first";
  },
  async close() {
    state.closes += 1;
  },
};

export let ctx: TestDb;
export let tenantId: string;
export let serverId: string;
const origDatabaseUrl = testEnv.DATABASE_URL;

beforeAll(async () => {
  __setMcpPoolFactoriesForTests({
    lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
    makeClient: () => fakeClient,
  });
  ctx = await createTestDb("mcp-pool-protocol");
  await closeDb();
  testEnv.DATABASE_URL = ctx.url;
  const t = await seedTenant(ctx.db, {
    slug: "t-pool-protocol",
    display_name: "Pool Protocol Tenant",
  });
  tenantId = t.id;
  const server = await seedMcpConnector(ctx.db, {
    tenant_id: tenantId,
    slug: "protofix",
    transport: "http",
    url: "https://protofix.example.test/mcp",
    auth: { kind: "none" },
  });
  serverId = server.id;
}, 30_000);

afterAll(async () => {
  __setMcpPoolFactoriesForTests(null);
  __resetMcpClientPoolForTests();
  await closeDb();
  if (origDatabaseUrl === undefined) delete testEnv.DATABASE_URL;
  else testEnv.DATABASE_URL = origDatabaseUrl;
  await ctx.cleanup();
}, 30_000);

beforeEach(() => {
  state = freshState();
  __resetMcpClientPoolForTests();
});

export function invoke(overrides: Partial<Parameters<typeof invokeRemoteTool>[0]> = {}) {
  return invokeRemoteTool({
    db: ctx.db,
    tenant_id: tenantId,
    actor_id: null,
    connector_id: serverId,
    connector_slug: "protofix",
    call: { operation: "call_tool", tool: "search", arguments: {} },
    environment: "prod",
    ...overrides,
  });
}
