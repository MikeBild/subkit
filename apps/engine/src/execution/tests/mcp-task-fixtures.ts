import { closeDb } from "../../db/client.ts";
import {
  __resetMcpClientPoolForTests,
  __setMcpPoolFactoriesForTests,
  type McpClientLike,
} from "../../mcp/client/pool.ts";
import { seedMcpConnector } from "../../mcp/client/test-fixtures.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { createEngineCtx, type EngineTestCtx } from "./setup.ts";

export type McpTaskRemote = {
  toolCalls: number;
  gets: number;
  status: string;
  result: unknown;
};

export type McpTaskFixture = {
  ctx: EngineTestCtx;
  connectorId: string;
  remote: McpTaskRemote;
  cleanup(): Promise<void>;
};

export async function createMcpTaskFixture(name: string): Promise<McpTaskFixture> {
  const originalDatabaseUrl = testEnv.DATABASE_URL;
  const remote: McpTaskRemote = {
    toolCalls: 0,
    gets: 0,
    status: "working",
    result: { content: [], structuredContent: { value: 41 } },
  };
  const client: McpClientLike = {
    async connect() {},
    async close() {},
    async listTools() {
      return {
        tools: [{ name: "long_task", description: "long", inputSchema: { type: "object" } }],
      };
    },
    async callTool() {
      remote.toolCalls += 1;
      return {
        content: [],
        resultType: "task",
        taskId: "remote-task-1",
        status: "working",
        pollIntervalMs: 1,
      };
    },
    async readResource() {
      return { contents: [] };
    },
    async getPrompt() {
      return { messages: [] };
    },
    async request(request) {
      if (request.method === "tasks/cancel") {
        remote.status = "cancelled";
        return {};
      }
      if (request.method !== "tasks/get")
        throw new Error(`unexpected MCP request ${request.method}`);
      remote.gets += 1;
      return {
        status: remote.status,
        pollIntervalMs: 1,
        ...(remote.status === "completed" ? { result: remote.result } : {}),
      };
    },
  };
  __setMcpPoolFactoriesForTests({
    lookupDns: (async () => [{ address: "93.184.216.34", family: 4 }]) as never,
    makeClient: () => client,
  });
  const ctx = await createEngineCtx(name);
  await closeDb();
  testEnv.DATABASE_URL = ctx.testDb.url;
  const connector = await seedMcpConnector(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    slug: "taskresume",
    display_name: "Task resume",
    environment: "dev",
    transport: "http",
    url: "https://mcp.example.test/tasks",
  });
  return {
    ctx,
    connectorId: connector.id,
    remote,
    async cleanup() {
      __resetMcpClientPoolForTests();
      __setMcpPoolFactoriesForTests(null);
      await closeDb();
      if (originalDatabaseUrl === undefined) delete testEnv.DATABASE_URL;
      else testEnv.DATABASE_URL = originalDatabaseUrl;
      await ctx.cleanup();
    },
  };
}
