import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _resetConfigForTests, loadConfig } from "../../config/loader.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createAiConnection } from "../../llm/index.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { defaultWebSearchDeps } from "./web-search.ts";

const configDir = mkdtempSync(join(tmpdir(), "subkit-web-search-"));
let ctx: TestDb;
let tenantA = "";
let tenantB = "";
let openAiId = "";

beforeAll(async () => {
  ctx = await createTestDb("web_search_connection");
  _resetConfigForTests();
  await loadConfig({
    env: { DATABASE_URL: ctx.url, NODE_ENV: "test" },
    configPathOverride: join(configDir, "subkit.config.json"),
  });
  tenantA = (await seedTenant(ctx.db)).id;
  tenantB = (await seedTenant(ctx.db)).id;
  const actor = (tenant_id: string) => ({
    tenant_id,
    actor_type: "system" as const,
    actor_id: null,
  });
  const openAi = await createAiConnection(ctx.db, actor(tenantA), {
    name: "OpenAI Research",
    kind: "openai",
    api_key: "sk-web-search-fixture",
  });
  if (!openAi) throw new Error("connection fixture failed");
  openAiId = openAi.id;
  await createAiConnection(ctx.db, actor(tenantB), {
    name: "Other Workspace",
    kind: "anthropic",
    api_key: "sk-ant-other-fixture",
  });
}, 120_000);

afterAll(async () => {
  _resetConfigForTests();
  await ctx.cleanup();
  rmSync(configDir, { recursive: true, force: true });
});

describe("web_search resolves its named AI connection in the workspace", () => {
  test("by name, ignoring case, and by id", async () => {
    const deps = defaultWebSearchDeps(ctx.db, tenantA);
    expect(await deps.findConnection("openai research")).toEqual({
      id: openAiId,
      name: "OpenAI Research",
      kind: "openai",
    });
    expect((await deps.findConnection(openAiId))?.name).toBe("OpenAI Research");
  });

  test("never finds a connection of another workspace", async () => {
    expect(
      await defaultWebSearchDeps(ctx.db, tenantA).findConnection("Other Workspace"),
    ).toBeNull();
    expect(await defaultWebSearchDeps(ctx.db, tenantB).findConnection(openAiId)).toBeNull();
    expect(
      await defaultWebSearchDeps(ctx.db, tenantB).findConnection("OpenAI Research"),
    ).toBeNull();
  });
});
