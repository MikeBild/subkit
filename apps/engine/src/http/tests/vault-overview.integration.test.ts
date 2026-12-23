import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { VAULT_OVERVIEW_SOURCES, type VaultOverviewEntry } from "@shared/vault-overview.ts";
import { eq } from "drizzle-orm";
import { getConfig } from "../../config/index.ts";
import { upsertTemplateOAuthCredentials } from "../../connectors/template-credentials.ts";
import { upsertCredential } from "../../credentials/index.ts";
import {
  chatWorkspaces,
  deviceRunners,
  llmUsage,
  outboundConnections,
} from "../../db/schema/index.ts";
import { createOrReuseDesktopInstallation } from "../../identity/index.ts";
import { bindAiConnectionToWorkspaceCredential } from "../../llm/persistence/connections.ts";
import { invokeListVaultItems } from "../../mcp/tools/vault.ts";
import { createSecretVersion, initializeRuntimeConfig } from "../../runtime-config/index.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { adminPrincipal } from "../../test-helpers/principals.ts";
import { seedConnector } from "../../test-helpers/seed.ts";
import { createHttpTestServer, createSecondaryTenant, type HttpTestServer } from "./setup.ts";

const nextId = createDeterministicUuidFactory(6);

const cliHome = mkdtempSync(join(tmpdir(), "subkit-vault-overview-"));
let ctx: HttpTestServer;
beforeAll(async () => {
  ctx = await createHttpTestServer("vault-overview");
});
afterAll(async () => {
  rmSync(cliHome, { force: true, recursive: true });
  await ctx?.cleanup();
});

const canary = "fixture-secret-never-in-inventory";
function request(path: string, key: string, body?: Record<string, unknown>) {
  return fetch(ctx.baseUrl + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function overview(key: string, query = "") {
  const response = await request(`/v1/vault/overview${query}`, key);
  const raw = await response.text();
  expect(response.status, raw).toBe(200);
  expect(raw).not.toContain(canary);
  expect(raw).not.toMatch(/ciphertext|auth_tag|secret:\/\/|last_error/);
  return (JSON.parse(raw) as { items: VaultOverviewEntry[] }).items;
}

test("lists each stored source once, follows active key references and enforces ownership", async () => {
  const { db, apiKey, tenantId } = ctx;
  const other = await createSecondaryTenant(ctx, "vault-overview");
  const config = getConfig();
  await initializeRuntimeConfig(db, {
    ...config,
    platform: { ...config.platform, slack: { ...config.platform.slack, signing_secret: canary } },
    llm: { ...config.llm, api_key: canary },
    tenants: { [tenantId]: { llm: { provider: "openai", api_key: canary } } },
  });
  await createSecretVersion(db, {
    name: `tenants.${tenantId}.settings.llm.api_key`,
    value: `${canary}-unused`,
    created_by: null,
  });
  expect(
    (
      await request("/v1/vault", apiKey, {
        kind: "secret",
        name: "personal",
        scope: "person",
        token: canary,
        description: canary,
      })
    ).status,
  ).toBe(201);
  const connector = await seedConnector(db, {
    tenant_id: tenantId,
    slug: "inventory-connector",
    environment: "dev",
    auth_type: "bearer",
  });
  await upsertCredential(
    {
      tenant_id: tenantId,
      connector_id: connector.id,
      environment: "dev",
      mode: "bearer",
      value: { mode: "bearer", token: canary },
      actor_id: null,
    },
    db,
  );
  await upsertTemplateOAuthCredentials(
    {
      tenant_id: tenantId,
      template_slug: "inventory",
      value: { client_id: canary, client_secret: canary },
      actor_id: null,
    },
    db,
  );
  const saved = await request("/v1/settings/ai/connections", apiKey, {
    name: "With key",
    kind: "openai",
    api_key: canary,
  });
  expect(saved.status).toBe(201);
  const ai = (await saved.json()) as { id: string };
  expect(
    (await request("/v1/settings/ai/connections", apiKey, { name: "No key", kind: "openai" }))
      .status,
  ).toBe(201);
  const direct = await request("/v1/settings/ai/connections", apiKey, {
    name: "Direct workspace access",
    kind: "openai",
  });
  expect(direct.status).toBe(201);
  const linked = (await direct.json()) as { id: string };
  expect(
    await bindAiConnectionToWorkspaceCredential(
      db,
      { tenant_id: tenantId, actor_id: ctx.userId, actor_type: "user" },
      linked.id,
      `secret://tenants.${tenantId}.settings.llm.api_key/1`,
    ),
  ).toMatchObject({ id: linked.id, has_key: true });
  await db.insert(chatWorkspaces).values(
    ["slack", "google_chat"].map((platform) => ({
      tenant_id: tenantId,
      platform: platform as "slack" | "google_chat",
      workspace_id: `space-${platform}`,
      bot_ciphertext: Buffer.from(canary),
      bot_iv: Buffer.from(canary),
      bot_auth_tag: Buffer.from(canary),
    })),
  );
  const expires = new Date("2030-01-01T00:00:00.000Z");
  const access = await createSecretVersion(db, {
    name: `connection.${tenantId}.overview.access_token`,
    value: canary,
    created_by: null,
  });
  const refresh = await createSecretVersion(db, {
    name: `connection.${tenantId}.overview.refresh_token`,
    value: canary,
    created_by: null,
  });
  await db.insert(outboundConnections).values({
    tenant_id: tenantId,
    name: "overview",
    base_url: "https://example.test",
    issuer: "https://example.test",
    authorization_endpoint: "https://example.test/auth",
    token_endpoint: "https://example.test/token",
    client_id: canary,
    scopes: [],
    access_token_version: access.version,
    refresh_token_version: refresh.version,
    expires_at: expires,
    last_error: canary,
  });
  const used = new Date("2030-01-01T01:00:00.000Z");
  await db.insert(llmUsage).values({
    tenant_id: tenantId,
    connection_id: ai.id,
    result: "success",
    flow: "chat",
    model: "fixture",
    month_bucket: 203001,
    created_at: used,
  });
  const { installation } = await createOrReuseDesktopInstallation(db, tenantId, ctx.userId, {
    device_id: nextId(),
    device_label: "Office laptop",
  });
  const [device] = await db
    .insert(deviceRunners)
    .values({
      tenant_id: tenantId,
      owner_user_id: ctx.userId,
      installation_id: installation.id,
      device_label: "Office laptop",
      public_key: canary,
      // allow-wall-clock: this seed must be current to represent a connected device.
      last_heartbeat_at: new Date(),
      vault_keys: ["runner-key"],
    })
    .returning({ id: deviceRunners.id });
  if (!device) throw new Error("Device seed failed");
  const rows = await overview(apiKey);
  expect(rows.filter((item) => item.source === "device")).toEqual([
    expect.objectContaining({
      id: `${device.id}/runner-key`,
      name: "Office laptop",
      scope: "person",
      owner_user_id: ctx.userId,
      kind: "runner-key",
    }),
  ]);
  expect(await overview(other.admin.apiKey, "?source=device")).toEqual([]);
  expect([...new Set(rows.map((row) => row.source))].sort()).toEqual(
    [...VAULT_OVERVIEW_SOURCES].sort(),
  );
  expect(
    rows.filter((row) => row.scope === "workspace" && row.source === "ai_setting"),
  ).toHaveLength(1);
  const instance = await overview(apiKey, "?scope=instance");
  expect(instance.map((row) => row.name)).toEqual(["llm.api_key", "platform.slack.signing_secret"]);
  expect(instance.every((row) => row.scope === "instance")).toBe(true);
  expect(await overview(other.admin.apiKey, "?scope=instance")).toEqual([]);
  expect(rows.find((row) => row.id === ai.id)).toMatchObject({
    source: "ai_connection",
    name: "With key",
    last_used_at: used.toISOString(),
    manage_path: `/v1/settings/ai/connections/${ai.id}`,
  });
  expect(rows.find((row) => row.source === "outbound_connection")).toMatchObject({
    expires_at: expires.toISOString(),
    auto_renew: true,
  });
  expect(
    rows.find((row) => row.source === "ai_setting" && row.scope === "workspace")?.manage_path,
  ).toBe(`/v1/settings/llm.api_key?tenant=${tenantId}`);
  expect((await overview(apiKey, "?scope=person")).map((row) => row.name).sort()).toEqual([
    "Office laptop",
    "personal",
  ]);
  expect((await overview(apiKey, "?source=ai_connection")).map((row) => row.id)).toEqual([ai.id]);
  const mcp = await invokeListVaultItems(
    { db, principal: adminPrincipal(tenantId, ctx.userId) },
    { overview: true },
  );
  expect(mcp).toMatchObject({ status: "ok", data: { items: rows } });
  const limited = await invokeListVaultItems(
    { db, principal: { ...adminPrincipal(tenantId, ctx.userId), scopes: ["vault:read"] } },
    { overview: true },
  );
  expect(limited).toMatchObject({
    status: "ok",
    data: {
      items: rows.filter((item) => ["vault", "connector", "template_client"].includes(item.source)),
    },
  });
  const denied = await invokeListVaultItems(
    { db, principal: { ...adminPrincipal(tenantId, ctx.userId), scopes: ["settings:read"] } },
    { overview: true },
  );
  expect(denied).toMatchObject({ status: "error", error_code: "policy_denied" });
  async function runVaultList(args: string[]) {
    const cli = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        resolve(import.meta.dir, "../../../../subkit/src/index.ts"),
        "vault",
        "list",
        ...args,
      ],
      {
        env: {
          HOME: cliHome,
          SUBKIT_HOME: join(cliHome, ".subkit"),
          SUBKIT_API_KEY: apiKey,
          SUBKIT_ENGINE_URL: ctx.baseUrl,
          SUBKIT_TENANT: tenantId,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [stdout, stderr, status] = await Promise.all([
      new Response(cli.stdout).text(),
      new Response(cli.stderr).text(),
      cli.exited,
    ]);
    expect(status, stderr).toBe(0);
    return stdout;
  }
  const table = await runVaultList([]);
  expect(table).toContain("With key");
  expect(table).toContain("outbound_connection");
  expect(JSON.parse(await runVaultList(["--source", "ai_connection", "--json"]))).toEqual(
    rows.filter((row) => row.source === "ai_connection"),
  );
  expect(JSON.parse(await runVaultList(["--source", "device", "--json"]))).toEqual(
    rows.filter((row) => row.source === "device"),
  );
  const legacy = JSON.parse(await runVaultList(["--json"]));
  expect(legacy.find((row: { name: string }) => row.name === "personal")).toHaveProperty("version");
  expect(await overview(other.admin.apiKey)).toEqual([]);
  const { installation: memberInstallation } = await createOrReuseDesktopInstallation(
    db,
    other.tenantId,
    other.member.userId,
    {
      device_id: nextId(),
      device_label: "Member laptop",
    },
  );
  await db.insert(deviceRunners).values({
    tenant_id: other.tenantId,
    owner_user_id: other.member.userId,
    installation_id: memberInstallation.id,
    device_label: "Member laptop",
    public_key: canary,
    // allow-wall-clock: this seed must be current to represent a connected device.
    last_heartbeat_at: new Date(),
    vault_keys: ["runner-key"],
  });
  expect(await overview(other.admin.apiKey, "?source=device")).toEqual([]);
  for (const [key, name] of [
    [other.admin.apiKey, "admin-private"],
    [other.member.apiKey, "member-private"],
  ] as const)
    expect(
      (await request("/v1/vault", key, { kind: "secret", name, scope: "person", token: canary }))
        .status,
    ).toBe(201);
  const card = await request("/v1/vault", other.member.apiKey, {
    kind: "card",
    name: "personal-card",
    scope: "person",
    value: { number: "4242424242424242", exp_month: 12, exp_year: 2090, holder: canary },
  });
  expect(card.status).toBe(201);
  const mine = await overview(other.member.apiKey, "?scope=person");
  expect(mine.find((row) => row.name === "personal-card")).toMatchObject({
    kind: "card",
    expires_at: "2091-01-01T00:00:00.000Z",
  });
  expect(JSON.stringify(mine)).not.toContain("4242424242424242");
  expect((await overview(other.member.apiKey)).map((row) => row.name)).toEqual([
    "Member laptop",
    "member-private",
    "personal-card",
  ]);
  expect((await overview(other.admin.apiKey)).map((row) => row.name)).toEqual(["admin-private"]);
  await db
    .update(deviceRunners)
    .set({ last_heartbeat_at: new Date(0) })
    .where(eq(deviceRunners.id, device.id));
  expect(await overview(apiKey, "?source=device")).toEqual([]);
});
