import { afterAll, beforeAll, expect, test } from "bun:test";
import { eq, getTableName, sql } from "drizzle-orm";
import type { Executor } from "../../db/client.ts";
import {
  authProviderConfigs,
  chatWorkspaces,
  connectors,
  engineSettings,
  executionSteps,
  executions,
  personalNotes,
  subscriptions,
  tenants,
  toolApprovals,
  users,
  vaultItems,
  webhooksInbound,
  workflowRunState,
  workflows,
  workflowVersions,
} from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import {
  renderVaultStockSql,
  VAULT_STOCK_INVENTORY,
  VAULT_STOCK_TABLES,
} from "../../db/vault-stock-sql.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { waitFor } from "../../test-helpers/determinism/wait.ts";
import { assertRegistryRewrapScope, RegistryRewrapScopeError } from "../rewrap-stock.ts";

const uuid = createDeterministicUuidFactory(0x570c);
const envelope = {
  ciphertext: new Uint8Array([1]),
  iv: new Uint8Array([2]),
  auth_tag: new Uint8Array([3]),
};
let ctx: TestDb;
let tenantId: string;
let workflowId: string;
let connectorId: string;
let executionId: string;

beforeAll(async () => {
  ctx = await createTestDb("rewrap-stock");
  const [tenant] = await ctx.db
    .insert(tenants)
    .values({ slug: "stock", display_name: "Stock" })
    .returning();
  if (!tenant) throw new Error("missing tenant fixture");
  tenantId = tenant.id;
  const [workflow] = await ctx.db
    .insert(workflows)
    .values({ tenant_id: tenantId, slug: "stock", name: "Stock", lifecycle: "active" })
    .returning();
  const [connector] = await ctx.db
    .insert(connectors)
    .values({ tenant_id: tenantId, slug: "stock", display_name: "Stock", driver: "http" })
    .returning();
  if (!workflow || !connector) throw new Error("missing parent fixture");
  workflowId = workflow.id;
  connectorId = connector.id;
  const [execution] = await ctx.db
    .insert(executions)
    .values({
      tenant_id: tenantId,
      status: "succeeded",
      request_source: "api",
      execution_mode: "dev",
    })
    .returning();
  if (!execution) throw new Error("missing execution fixture");
  executionId = execution.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

async function present(tx: Executor) {
  const result = await tx.execute<{ present: boolean }>(
    sql`SELECT subkit.vault_non_registry_stock_present() AS present`,
  );
  return result.rows[0]?.present;
}

async function expectRefused(tx: Executor) {
  expect(await present(tx)).toBe(true);
  await expect(assertRegistryRewrapScope(tx)).rejects.toMatchObject({
    code: "vault_non_registry_stock_unsupported",
    message: new RegistryRewrapScopeError().message,
  });
}

const byteStocks = [
  {
    table: authProviderConfigs,
    seed: async (tx: Executor, id: string) => {
      await tx.insert(authProviderConfigs).values({
        id,
        tenant_id: tenantId,
        provider: "historical",
        priority: 1,
        config_iv: envelope.iv,
      });
    },
  },
  {
    table: chatWorkspaces,
    seed: async (tx: Executor, id: string) => {
      await tx.insert(chatWorkspaces).values({
        id,
        tenant_id: tenantId,
        platform: "slack",
        workspace_id: id,
        bot_ciphertext: envelope.ciphertext,
        bot_iv: envelope.iv,
        bot_auth_tag: envelope.auth_tag,
      });
    },
  },
  {
    table: vaultItems,
    seed: async (tx: Executor, id: string) => {
      await tx.insert(vaultItems).values({
        id,
        tenant_id: tenantId,
        connector_id: connectorId,
        environment: "dev",
        mode: "bearer",
        ...envelope,
        deleted_at: new Date(FROZEN_NOW),
        oauth2_refresh_ciphertext: envelope.ciphertext,
        oauth2_refresh_iv: envelope.iv,
        oauth2_refresh_auth_tag: envelope.auth_tag,
      });
    },
  },
  {
    table: subscriptions,
    seed: async (tx: Executor, id: string) => {
      await tx.insert(subscriptions).values({
        id,
        tenant_id: tenantId,
        event_pattern: "execution.*",
        target_url: "https://example.test/hook",
        secret_ciphertext: envelope.ciphertext,
        secret_iv: envelope.iv,
        secret_auth_tag: envelope.auth_tag,
        rotating_secret_ciphertext: envelope.ciphertext,
        rotating_secret_iv: envelope.iv,
        rotating_secret_auth_tag: envelope.auth_tag,
      });
    },
  },
  {
    table: toolApprovals,
    seed: async (tx: Executor, id: string) => {
      await tx.insert(toolApprovals).values({
        id,
        tenant_id: tenantId,
        principal_id: uuid(),
        tool: "example",
        surface: "mcp",
        args_ciphertext: envelope.ciphertext,
        args_iv: envelope.iv,
        args_auth_tag: envelope.auth_tag,
        args_hash: "a".repeat(64),
        preview_ciphertext: envelope.ciphertext,
        preview_iv: envelope.iv,
        preview_auth_tag: envelope.auth_tag,
        expires_at: new Date(FROZEN_NOW),
      });
    },
  },
  {
    table: webhooksInbound,
    seed: async (tx: Executor, id: string) => {
      await tx.insert(webhooksInbound).values({
        id,
        tenant_id: tenantId,
        slug: id,
        workflow_id: workflowId,
        verifier: "hmac",
        secret_ciphertext: envelope.ciphertext,
        secret_iv: envelope.iv,
        secret_auth_tag: envelope.auth_tag,
      });
    },
  },
  {
    table: workflowRunState,
    seed: async (tx: Executor, id: string) => {
      await tx
        .insert(workflowRunState)
        .values({ id, tenant_id: tenantId, workflow_id: workflowId, key: id, ...envelope });
    },
  },
];

for (const stock of byteStocks) {
  test(`retained ${getTableName(stock.table)} envelope refuses settings-only rewrap`, async () => {
    await ctx.db.transaction(async (tx) => {
      const id = uuid();
      await stock.seed(tx, id);
      await expectRefused(tx);
      await tx.delete(stock.table).where(eq(stock.table.id, id));
      expect(await present(tx)).toBe(false);
      await assertRegistryRewrapScope(tx);
    });
  });
}

for (const column of ["input", "source_ref", "sensitive_result"] as const) {
  test(`sensitive executions.${column} is detected recursively`, async () => {
    await ctx.db.transaction(async (tx) => {
      await tx
        .update(executions)
        .set({
          [column]: {
            nested: [{ $sensitive: true, ciphertext: "opaque", iv: "opaque", auth_tag: "opaque" }],
          },
        })
        .where(eq(executions.id, executionId));
      await expectRefused(tx);
      await tx
        .update(executions)
        .set({ [column]: null })
        .where(eq(executions.id, executionId));
    });
  });
}

test("sensitive step outputs and persisted request proofs are both protected", async () => {
  await ctx.db.transaction(async (tx) => {
    const id = uuid();
    await tx.insert(executionSteps).values({
      id,
      tenant_id: tenantId,
      execution_id: executionId,
      step_key: "stock",
      kind: "request",
      status: "succeeded",
      output_preview: { $sensitive: true },
    });
    await expectRefused(tx);
    await tx
      .update(executionSteps)
      .set({
        output_preview: null,
        request_meta: { extras: { prepared_request_proof: { digest: "a".repeat(64) } } },
      })
      .where(eq(executionSteps.id, id));
    await expectRefused(tx);
    await tx.delete(executionSteps).where(eq(executionSteps.id, id));
  });
});

test("persisted dispatch proofs refuse while ordinary unencrypted content remains allowed", async () => {
  await ctx.db.transaction(async (tx) => {
    await tx
      .update(executions)
      .set({ input: { plain: "allowed", $sensitive: false } })
      .where(eq(executions.id, executionId));
    expect(await present(tx)).toBe(false);
    await assertRegistryRewrapScope(tx);
    const id = uuid();
    const [version] = await tx
      .insert(workflowVersions)
      .values({ tenant_id: tenantId, workflow_id: workflowId, version: 1, dag: {} })
      .returning({ id: workflowVersions.id });
    if (!version) throw new Error("missing dispatch workflow fixture");
    await tx.insert(executions).values({
      id,
      tenant_id: tenantId,
      status: "succeeded",
      request_source: "api",
      execution_mode: "dev",
      tool_approval_id: uuid(),
      source_kind: "saved",
      workflow_id: workflowId,
      workflow_version_id: version.id,
    });
    await tx
      .update(executions)
      .set({
        tool_approval_dispatches: {
          step: { digest: "a".repeat(64), attempts: 1, step_key: "step" },
        },
      })
      .where(eq(executions.id, id));
    await expectRefused(tx);
    await tx.delete(executions).where(eq(executions.id, id));
    expect(await present(tx)).toBe(false);
    await tx.delete(workflowVersions).where(eq(workflowVersions.id, version.id));
  });
});

test("shipped stock detection matches the declared stock inventory", async () => {
  const shipped = await ctx.pool.query<{ source: string }>(
    "SELECT prosrc AS source FROM pg_catalog.pg_proc WHERE oid='subkit.vault_non_registry_stock_present()'::regprocedure",
  );
  expect(shipped.rows[0]?.source.trim()).toBe(renderVaultStockSql().split("$$")[1]?.trim());
});

const REGISTRY_TABLES = ["runtime_secret_versions"];

test("every encrypted column of the schema is part of the inventory", async () => {
  const columns = await ctx.pool.query<{ table: string; column: string }>(
    `SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
     WHERE table_schema='subkit' AND data_type='bytea' AND column_name ~ '(^|_)(ciphertext|iv|auth_tag)$'`,
  );
  const declared = new Set(
    VAULT_STOCK_INVENTORY.flatMap((stock) =>
      stock.columns.map((column) => `${stock.table}.${column.name}`),
    ),
  );
  const missing = columns.rows
    .filter((row) => !REGISTRY_TABLES.includes(row.table))
    .map((row) => `${row.table}.${row.column}`)
    .filter((name) => !declared.has(name));
  expect(columns.rows.length).toBeGreaterThan(20);
  expect(missing).toEqual([]);
});

test("a single personal note refuses settings-only rewrap", async () => {
  await ctx.db.transaction(async (tx) => {
    const user_id = uuid();
    await tx.insert(users).values({
      id: user_id,
      tenant_id: tenantId,
      email: "note@stock.test",
      role_id: await builtinRoleId(tx, "admin"),
    });
    const [note] = await tx
      .insert(personalNotes)
      .values({
        tenant_id: tenantId,
        user_id,
        area: "preferences",
        slug: "stock-note",
        origin: "stated",
        text_ciphertext: envelope.ciphertext,
        text_iv: envelope.iv,
        text_auth_tag: envelope.auth_tag,
      })
      .returning({ id: personalNotes.id });
    if (!note) throw new Error("missing note fixture");
    await expectRefused(tx);
    await tx.delete(personalNotes).where(eq(personalNotes.id, note.id));
    expect(await present(tx)).toBe(false);
  });
});

test("the broker's stored private key refuses, other engine settings do not", async () => {
  await ctx.db.transaction(async (tx) => {
    await tx.insert(engineSettings).values({ key: "stock.plain", value: { iv: "a plain word" } });
    expect(await present(tx)).toBe(false);
    await tx.insert(engineSettings).values({
      key: "stock.broker",
      value: { instance_id: "i", private_key: { ciphertext: "a", iv: "b", auth_tag: "c" } },
    });
    await expectRefused(tx);
    await tx.delete(engineSettings).where(eq(engineSettings.key, "stock.broker"));
    await tx.delete(engineSettings).where(eq(engineSettings.key, "stock.plain"));
  });
});

test("stock inventory remains lexical and covers every fixed declared table", () => {
  expect(VAULT_STOCK_TABLES).toEqual([...VAULT_STOCK_TABLES].sort());
  expect(new Set(VAULT_STOCK_TABLES).size).toBe(VAULT_STOCK_INVENTORY.length);
});

test("scope locks freeze concurrent stock writers until the maintenance transaction ends", async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let locked = false;
  const maintenance = ctx.db.transaction(async (tx) => {
    await assertRegistryRewrapScope(tx);
    locked = true;
    await gate;
  });
  await waitFor(() => locked, { label: "stock share locks acquired", sleepMs: 5 });
  const writer = await ctx.pool.connect();
  try {
    const pid = await writer.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
    const id = uuid();
    const pending = writer.query(
      "INSERT INTO subkit.auth_provider_configs(id,tenant_id,provider,priority,config_iv) VALUES($1,$2,'stock',1,$3)",
      [id, tenantId, Buffer.from([1])],
    );
    await waitFor(
      async () => {
        const result = await ctx.pool.query<{ blocked: boolean }>(
          "SELECT cardinality(pg_blocking_pids($1))>0 AS blocked",
          [pid.rows[0]?.pid],
        );
        return result.rows[0]?.blocked;
      },
      { label: "stock writer waits for maintenance", sleepMs: 5 },
    );
    release();
    await maintenance;
    await pending;
    await ctx.db.transaction(expectRefused);
    await ctx.db.delete(authProviderConfigs).where(eq(authProviderConfigs.id, id));
  } finally {
    release();
    await maintenance;
    writer.release();
  }
});
