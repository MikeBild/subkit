import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { _resetConfigForTests, loadConfig } from "../../config/loader.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createAiConnection } from "../../llm/index.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { loadWebSearchCapabilityGaps } from "../web-search-capability.ts";

let ctx: TestDb;
let capable = "";
let empty = "";

const watcher = (connection: string) => ({
  steps: [
    { id: "settings", kind: "transform" },
    { id: "search", kind: "web_search", connection },
  ],
});

beforeAll(async () => {
  ctx = await createTestDb("web_search_capability");
  _resetConfigForTests();
  await loadConfig({ env: { DATABASE_URL: ctx.url, NODE_ENV: "test" } });
  capable = (await seedTenant(ctx.db)).id;
  empty = (await seedTenant(ctx.db)).id;
  const created = await createAiConnection(
    ctx.db,
    { tenant_id: capable, actor_type: "system", actor_id: null },
    { name: "OpenAI Research", kind: "openai", api_key: "sk-capability-fixture" },
  );
  if (!created) throw new Error("connection fixture failed");
}, 120_000);

afterAll(async () => {
  _resetConfigForTests();
  await ctx.cleanup();
});

describe("authoring names a missing web search capability", () => {
  test("a workspace without an AI connection gets the offer to connect a model", async () => {
    const gaps = await loadWebSearchCapabilityGaps(ctx.db, empty, watcher("OpenAI Research"));
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ step_id: "search", code: "web_search_capability_missing" });
    expect(gaps[0]?.offer).toContain("Settings › AI");
  });

  test("another workspace's connection never satisfies the step", async () => {
    const gaps = await loadWebSearchCapabilityGaps(ctx.db, empty, watcher("openai research"));
    expect(gaps.map((g) => g.step_id)).toEqual(["search"]);
  });

  test("the workspace's own capable connection, named in any case, is no gap", async () => {
    expect(await loadWebSearchCapabilityGaps(ctx.db, capable, watcher("openai research"))).toEqual(
      [],
    );
  });

  test("a wrong name in a capable workspace suggests the existing connection", async () => {
    const gaps = await loadWebSearchCapabilityGaps(ctx.db, capable, watcher("openai"));
    expect(gaps[0]).toMatchObject({ code: "web_search_connection_missing", connection: "openai" });
    expect(gaps[0]?.offer).toContain('"OpenAI Research"');
  });

  test("a workflow without web_search reads no connections and has no gap", async () => {
    expect(
      await loadWebSearchCapabilityGaps(ctx.db, empty, { steps: [{ kind: "transform" }] }),
    ).toEqual([]);
  });
});
