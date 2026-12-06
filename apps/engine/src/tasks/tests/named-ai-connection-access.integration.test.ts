import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { _resetConfigForTests, loadConfig } from "../../config/loader.ts";
import { authIdentities, roles, users } from "../../db/schema/index.ts";
import { createAiConnection } from "../../llm/persistence/connections.ts";
import { replaceAiRoleRoute } from "../../llm/persistence/role-routes.ts";
import {
  aiAccessFor,
  aiAccessIsWorkspaceOwned,
  workspaceAccessFor,
} from "../../llm/runtime/workspace-access.ts";
import { readAiAccess } from "../../operator/ai-access-attention.ts";
import { FROZEN_NOW } from "../../test-helpers/determinism/clock.ts";
import { configureHostedPolicyForTests } from "../../test-helpers/hosted-policy.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { startTaskRun, tenantAiAccessConfigured } from "../index.ts";
import { ctx, ownedTask, recordingDeps, useTaskDb, type Workspace } from "./fixtures.ts";

useTaskDb("tasks_named_ai_connection");

let sequence = 0;
let configDir = "";

beforeAll(async () => {
  configDir = mkdtempSync(join(tmpdir(), "subkit-named-ai-connection-"));
  const file = join(configDir, "subkit.config.json");
  writeFileSync(
    file,
    JSON.stringify({
      llm: {
        provider: "anthropic",
        providers: { anthropic: { api_key: "sk-ant-operator-key" } },
      },
    }),
  );
  _resetConfigForTests();
  await loadConfig({
    env: { DATABASE_URL: ctx.url, NODE_ENV: "test" },
    configPathOverride: file,
  });
  await configureHostedPolicyForTests(ctx.db, ctx.url);
}, 120_000);

afterAll(() => {
  _resetConfigForTests();
  rmSync(configDir, { recursive: true, force: true });
});

async function person(tenant_id: string, role: string): Promise<ResolvedPrincipal> {
  const [roleRow] = await ctx.db
    .select({ id: roles.id })
    .from(roles)
    .where(and(isNull(roles.tenant_id), eq(roles.name, role)))
    .limit(1);
  if (!roleRow) throw new Error(`missing role ${role}`);
  const [user] = await ctx.db
    .insert(users)
    .values({ tenant_id, email: `${role}-${++sequence}@named-ai.test`, role_id: roleRow.id })
    .returning({ id: users.id });
  if (!user) throw new Error("missing user");
  return { provider: "session", kind: "user", id: user.id, tenant_id, roles: [role] };
}

async function selfServiceWorkspace(): Promise<Workspace> {
  const [identity] = await ctx.db
    .insert(authIdentities)
    .values({
      issuer_url: "https://id.example.test",
      subject: `named-ai-${++sequence}`,
      email: `owner-${sequence}@named-ai.test`,
    })
    .returning({ id: authIdentities.id });
  if (!identity) throw new Error("owner identity fixture failed");
  const tenant_id = (
    await seedTenant(ctx.db, { origin: "self_service", owner_identity_id: identity.id })
  ).id;
  const w: Workspace = {
    tenant_id,
    owner: await person(tenant_id, "member"),
    member: await person(tenant_id, "member"),
    admin: await person(tenant_id, "admin"),
  };
  return w;
}

async function selfServiceWorkspaceWithNamedChatConnection(): Promise<Workspace> {
  const w = await selfServiceWorkspace();
  const actor = { tenant_id: w.tenant_id, actor_type: "user" as const, actor_id: w.admin.id };
  const connection = await createAiConnection(ctx.db, actor, {
    name: "Anthropic",
    kind: "anthropic",
    api_key: "sk-ant-named-connection-fixture",
  });
  if (!connection) throw new Error("named AI connection fixture failed");
  expect(
    await replaceAiRoleRoute(ctx.db, actor, "chat", [
      { connection_id: connection.id, model: "claude-opus-5-5" },
    ]),
  ).toBe("saved");
  return w;
}

describe("AI access for tasks in a self-service workspace with a named connection", () => {
  test("chat already counts the named connection as configured AI access", async () => {
    const w = await selfServiceWorkspaceWithNamedChatConnection();
    const chat = await workspaceAccessFor(
      ctx.db,
      { id: w.tenant_id, origin: "self_service" },
      "chat",
    );
    expect(chat.access.configured).toBe(true);
  });

  test("the task admission check accepts the same named connection that chat uses", async () => {
    const w = await selfServiceWorkspaceWithNamedChatConnection();
    expect(await tenantAiAccessConfigured(ctx.db, w.tenant_id)).toBe(true);
  });

  test("starting a task is not refused with ai_access_missing", async () => {
    const w = await selfServiceWorkspaceWithNamedChatConnection();
    const task = await ownedTask(w);
    const { deps } = recordingDeps({ aiAccessConfigured: tenantAiAccessConfigured });
    const result = await startTaskRun(
      { tenant_id: w.tenant_id, task_id: task.id, trigger: "manual", started_by: w.admin },
      ctx.db,
      deps,
    );
    expect(result).not.toEqual({ admitted: false, reason: "ai_access_missing" });
  });
});

describe("every surface reads AI access from the same resolver", () => {
  test("chat, authoring, tasks, overview and onboarding all count the named connection", async () => {
    const w = await selfServiceWorkspaceWithNamedChatConnection();
    for (const role of ["chat", "authoring", "background"] as const)
      expect(await aiAccessFor(ctx.db, w.tenant_id, role)).toEqual({
        configured: true,
        role,
        source: "named_route",
      });
    expect(await readAiAccess(ctx.db, w.tenant_id, new Date(FROZEN_NOW))).toEqual([]);
    expect(aiAccessIsWorkspaceOwned(await aiAccessFor(ctx.db, w.tenant_id, "chat"))).toBe(true);
  });

  test("without any AI access the refusal names the missing role", async () => {
    const w = await selfServiceWorkspace();
    const task = await aiAccessFor(ctx.db, w.tenant_id, "background");
    expect(task).toMatchObject({ configured: false, gap: "access_missing" });
    expect(!task.configured && task.message).toContain("background or chat role");
    const chat = await workspaceAccessFor(
      ctx.db,
      { id: w.tenant_id, origin: "self_service" },
      "chat",
    );
    expect(chat.access.configured).toBe(false);
    expect(!chat.resolved.configured && chat.resolved.message).toContain("to the chat role");
    expect(
      (await readAiAccess(ctx.db, w.tenant_id, new Date(FROZEN_NOW))).map(
        (item) => item.item.reason,
      ),
    ).toEqual(["ai_access_missing"]);
  });
});
