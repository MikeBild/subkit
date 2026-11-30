import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  type ElicitRequest,
  ElicitRequestSchema,
  type ElicitResult,
} from "@modelcontextprotocol/sdk/types.js";
import { and, eq, isNull } from "drizzle-orm";
import { MCP_AUTHORING_SCOPE } from "../../auth/scopes.ts";
import {
  apiKeys,
  connectors,
  executionSteps,
  executions,
  roles,
  skills,
  systemAccounts,
  tenants,
  users,
  workflows,
  workflowVersions,
} from "../../db/schema/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../../http/tests/setup.ts";
import { generateKey } from "../../identity/api-key.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import type { WorkflowDef } from "../../workflows/types.ts";

export interface McpTestSuite {
  http: HttpTestServer;
  cleanup: () => Promise<void>;
  connect: () => Promise<Client>;
  connectWithApiKey: (apiKey: string) => Promise<Client>;
  connectElicitation: (
    handler: (request: ElicitRequest) => Promise<ElicitResult>,
  ) => Promise<Client>;
  connectUrlElicitation: (
    handler: (request: ElicitRequest) => Promise<ElicitResult>,
  ) => Promise<Client>;
  connectTasksElicitation: (
    handler: (request: ElicitRequest) => Promise<ElicitResult>,
  ) => Promise<Client>;
  issueApiKey: (scopes: string[]) => Promise<{ plaintext: string }>;
  issueApiKeyForTenant: (
    tenantId: string,
    userId: string,
    scopes: string[],
  ) => Promise<{ plaintext: string }>;
  issueSystemAccountApiKey: (
    scopes: string[],
    opts?: { roleName?: string; name?: string },
  ) => Promise<{ plaintext: string; system_account_id: string }>;
  connectTasks: () => Promise<Client>;
  connectTasksWithApiKey: (apiKey: string) => Promise<Client>;
  seedWorkflow: (def: WorkflowDef & { slug: string }) => Promise<{ id: string; slug: string }>;
  seedTenant: (label: string) => Promise<{ tenantId: string; userId: string }>;
  seedConnector: (overrides?: Partial<ConnectorSeed>) => Promise<{ id: string }>;
  seedConnectorForTenant: (
    tenantId: string,
    overrides?: Partial<ConnectorSeed>,
  ) => Promise<{ id: string }>;
  seedSkill: (overrides?: Partial<SkillSeed>) => Promise<{ id: string }>;
  seedExecution: (opts?: SeedExecutionOpts) => Promise<{ execution_id: string }>;
}

interface StartMcpTestSuiteOptions {
  withQueue?: boolean;
  askBeforeWriting?: boolean;
}

interface SeedExecutionStep {
  step_key: string;
  kind?: string;
  status?: string;
  duration_ms?: number;
  output_preview?: unknown;
}

interface SeedExecutionOpts {
  status?: "succeeded" | "failed";
  steps?: SeedExecutionStep[];
}

interface ConnectorSeed {
  slug: string;
  display_name: string;
  driver: string;
  environment: "dev" | "prod";
  base_url: string;
}

interface SkillSeed {
  title: string;
  body: string;
  examples: unknown;
  arguments: unknown[];
}

export async function startMcpTestSuite(
  label: string,
  opts: StartMcpTestSuiteOptions = {},
): Promise<McpTestSuite> {
  const http = await createHttpTestServer(`mcp-${label}`);
  if (opts.askBeforeWriting !== undefined) {
    await writeSetupPreferences(
      http.db,
      { tenant_id: http.tenantId, user_id: http.userId },
      { ask_before_writing: opts.askBeforeWriting },
    );
  }

  let bossCleanup: (() => Promise<void>) | null = null;
  if (opts.withQueue) {
    const { startBoss, stopBoss } = await import("../../queue/boss.ts");
    const { registerConversationRunTurnHandler } = await import(
      "../../queue/handlers/conversation-run-turn.ts"
    );
    const boss = await startBoss({ connectionString: http.testDb.url });
    await registerConversationRunTurnHandler({ boss, db: http.db });
    bossCleanup = async () => {
      await stopBoss(5_000);
    };
  }

  const openClients: Client[] = [];

  let authoringKey: string | null = null;
  const defaultApiKey = async (): Promise<string> => {
    if (!authoringKey) authoringKey = (await issueApiKey([MCP_AUTHORING_SCOPE])).plaintext;
    return authoringKey;
  };

  const connect = async (): Promise<Client> => {
    return connectWithApiKey(await defaultApiKey());
  };

  const connectWithApiKey = async (apiKey: string): Promise<Client> => {
    const transport = new StreamableHTTPClientTransport(new URL(`${http.baseUrl}/mcp`), {
      requestInit: {
        headers: { authorization: `Bearer ${apiKey}` },
      },
    });
    const client = new Client({ name: "subkit-mcp-tests", version: "0.0.0" });
    await client.connect(transport as unknown as Transport);
    openClients.push(client);
    return client;
  };

  const connectTasks = async (): Promise<Client> => {
    return connectTasksWithApiKey(await defaultApiKey());
  };

  const connectTasksElicitation = async (
    handler: (request: ElicitRequest) => Promise<ElicitResult>,
  ): Promise<Client> => {
    const transport = new StreamableHTTPClientTransport(new URL(`${http.baseUrl}/mcp`), {
      requestInit: {
        headers: { authorization: `Bearer ${await defaultApiKey()}` },
      },
    });
    const client = new Client(
      { name: "subkit-mcp-tests-tasks-elicitation", version: "0.0.0" },
      {
        capabilities: {
          elicitation: { form: {} },
          tasks: { list: {}, cancel: {}, requests: { tools: { call: {} } } },
        },
      },
    );
    client.setRequestHandler(ElicitRequestSchema, async (request) => handler(request));
    await client.connect(transport as unknown as Transport);
    openClients.push(client);
    return client;
  };

  const connectElicitation = async (
    handler: (request: ElicitRequest) => Promise<ElicitResult>,
  ): Promise<Client> => {
    const transport = new StreamableHTTPClientTransport(new URL(`${http.baseUrl}/mcp`), {
      requestInit: {
        headers: { authorization: `Bearer ${await defaultApiKey()}` },
      },
    });
    const client = new Client(
      { name: "subkit-mcp-tests-elicitation", version: "0.0.0" },
      { capabilities: { elicitation: { form: {} } } },
    );
    client.setRequestHandler(ElicitRequestSchema, async (request) => handler(request));
    await client.connect(transport as unknown as Transport);
    openClients.push(client);
    return client;
  };

  const connectUrlElicitation = async (
    handler: (request: ElicitRequest) => Promise<ElicitResult>,
  ): Promise<Client> => {
    const transport = new StreamableHTTPClientTransport(new URL(`${http.baseUrl}/mcp`), {
      requestInit: {
        headers: { authorization: `Bearer ${await defaultApiKey()}` },
      },
    });
    const client = new Client(
      { name: "subkit-mcp-tests-url-elicitation", version: "0.0.0" },
      { capabilities: { elicitation: { url: {} } } },
    );
    client.setRequestHandler(ElicitRequestSchema, async (request) => handler(request));
    await client.connect(transport as unknown as Transport);
    openClients.push(client);
    return client;
  };

  const connectTasksWithApiKey = async (apiKey: string): Promise<Client> => {
    const transport = new StreamableHTTPClientTransport(new URL(`${http.baseUrl}/mcp`), {
      requestInit: {
        headers: { authorization: `Bearer ${apiKey}` },
      },
    });
    const client = new Client(
      { name: "subkit-mcp-tests-tasks", version: "0.0.0" },
      { capabilities: { tasks: { list: {}, cancel: {}, requests: { tools: { call: {} } } } } },
    );
    await client.connect(transport as unknown as Transport);
    openClients.push(client);
    return client;
  };

  const issueApiKey = async (scopes: string[]): Promise<{ plaintext: string }> => {
    return issueApiKeyForTenant(http.tenantId, http.userId, scopes);
  };

  const issueApiKeyForTenant = async (
    tenantId: string,
    userId: string,
    scopes: string[],
  ): Promise<{ plaintext: string }> => {
    const key = generateKey();
    const [row] = await http.db
      .insert(apiKeys)
      .values({
        tenant_id: tenantId,
        user_id: userId,
        prefix: key.prefix,
        token_sha256: key.hash,
        scopes,
      })
      .returning({ id: apiKeys.id });
    if (!row) throw new Error("seed api key failed");
    return { plaintext: key.plaintext };
  };

  const issueSystemAccountApiKey = async (
    scopes: string[],
    opts: { roleName?: string; name?: string } = {},
  ): Promise<{ plaintext: string; system_account_id: string }> => {
    const roleName = opts.roleName ?? "member";
    const [role] = await http.db
      .select({ id: roles.id })
      .from(roles)
      .where(and(isNull(roles.tenant_id), eq(roles.name, roleName)))
      .limit(1);
    if (!role) throw new Error(`global role ${roleName} not seeded`);
    const [account] = await http.db
      .insert(systemAccounts)
      .values({
        tenant_id: http.tenantId,
        name: opts.name ?? `bot-${label}-${Math.random().toString(36).slice(2, 8)}`,
        role_id: role.id,
      })
      .returning({ id: systemAccounts.id });
    if (!account) throw new Error("seed system account failed");
    const key = generateKey();
    const [row] = await http.db
      .insert(apiKeys)
      .values({
        tenant_id: http.tenantId,
        system_account_id: account.id,
        prefix: key.prefix,
        token_sha256: key.hash,
        scopes,
      })
      .returning({ id: apiKeys.id });
    if (!row) throw new Error("seed system account api key failed");
    return { plaintext: key.plaintext, system_account_id: account.id };
  };

  const seedWorkflow = async (
    def: WorkflowDef & { slug: string },
  ): Promise<{ id: string; slug: string }> => {
    const [wf] = await http.db
      .insert(workflows)
      .values({
        tenant_id: http.tenantId,
        slug: def.slug,
        name: def.name,
        ...(def.description ? { description: def.description, description_source: "human" } : {}),
        lifecycle: "active",
      })
      .returning();
    if (!wf) throw new Error("seed workflow failed");
    const [v] = await http.db
      .insert(workflowVersions)
      .values({
        tenant_id: http.tenantId,
        workflow_id: wf.id,
        version: 1,
        dag: def,
      })
      .returning();
    if (!v) throw new Error("seed workflow_versions failed");
    await http.db
      .update(workflows)
      .set({ current_version_id: v.id })
      .where(eq(workflows.id, wf.id));
    return { id: wf.id, slug: def.slug };
  };

  const seedTenant = async (label: string): Promise<{ tenantId: string; userId: string }> => {
    const [tenant] = await http.db
      .insert(tenants)
      .values({ slug: `t2-${label}`, display_name: `Second Tenant ${label}` })
      .returning();
    if (!tenant) throw new Error("seed second tenant failed");
    const [user] = await http.db
      .insert(users)
      .values({
        tenant_id: tenant.id,
        email: `admin-${label}@second.test.local`,
        role_id: await builtinRoleId(http.db, "admin"),
      })
      .returning();
    if (!user) throw new Error("seed second tenant user failed");
    return { tenantId: tenant.id, userId: user.id };
  };

  const seedConnector = async (overrides: Partial<ConnectorSeed> = {}): Promise<{ id: string }> => {
    return seedConnectorForTenant(http.tenantId, overrides);
  };

  const seedConnectorForTenant = async (
    tenantId: string,
    overrides: Partial<ConnectorSeed> = {},
  ): Promise<{ id: string }> => {
    const [row] = await http.db
      .insert(connectors)
      .values({
        tenant_id: tenantId,
        slug: overrides.slug ?? `cn-${Math.random().toString(36).slice(2, 8)}`,
        display_name: overrides.display_name ?? "Test Connector",
        driver: overrides.driver ?? "http",
        environment: overrides.environment ?? "dev",
        auth_type: "none",
        base_url: overrides.base_url ?? "https://example.test",
        config: {},
      })
      .returning();
    if (!row) throw new Error("seed connector failed");
    return { id: row.id };
  };

  const seedSkill = async (overrides: Partial<SkillSeed> = {}): Promise<{ id: string }> => {
    const [row] = await http.db
      .insert(skills)
      .values({
        tenant_id: http.tenantId,
        scope: "global",
        title: overrides.title ?? "How to bake bread",
        body: overrides.body ?? "Mix flour, water, salt. Bake.",
        examples: overrides.examples ?? {
          examples: ["example one", "example two"],
          best_practices: [],
          pitfalls: [],
          doc_refs: [],
        },
        arguments: overrides.arguments ?? [],
        lifecycle: "active",
        version: 1,
      })
      .returning();
    if (!row) throw new Error("seed skill failed");
    return { id: row.id };
  };

  const seedExecution = async (opts: SeedExecutionOpts = {}): Promise<{ execution_id: string }> => {
    const [exec] = await http.db
      .insert(executions)
      .values({
        tenant_id: http.tenantId,
        status: opts.status ?? "succeeded",
        source_kind: "draft",
        request_source: "test",
        execution_mode: "dev",
      })
      .returning();
    if (!exec) throw new Error("seed execution failed");
    const steps = opts.steps ?? [
      { step_key: "step_one", kind: "request", status: "succeeded", duration_ms: 12 },
    ];
    let idx = 0;
    for (const s of steps) {
      await http.db.insert(executionSteps).values({
        tenant_id: http.tenantId,
        execution_id: exec.id,
        step_key: s.step_key,
        step_index: idx++,
        kind: s.kind ?? "request",
        status: s.status ?? "succeeded",
        duration_ms: s.duration_ms ?? 0,
        ...(s.output_preview !== undefined ? { output_preview: s.output_preview } : {}),
      });
    }
    return { execution_id: exec.id };
  };

  const cleanup = async (): Promise<void> => {
    for (const c of openClients) {
      try {
        await c.close();
      } catch {}
    }
    if (bossCleanup) {
      try {
        await bossCleanup();
      } catch {}
    }
    await http.cleanup();
  };

  return {
    http,
    cleanup,
    connect,
    connectWithApiKey,
    connectElicitation,
    connectUrlElicitation,
    issueApiKey,
    issueApiKeyForTenant,
    issueSystemAccountApiKey,
    connectTasks,
    connectTasksElicitation,
    connectTasksWithApiKey,
    seedWorkflow,
    seedTenant,
    seedConnector,
    seedConnectorForTenant,
    seedSkill,
    seedExecution,
  };
}
