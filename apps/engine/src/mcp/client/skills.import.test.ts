import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { seedTenant } from "../../test-helpers/seed.ts";
import { importExternalMcpSkillPackage } from "../persistence/skill-import.ts";
import { seedMcpConnector } from "./test-fixtures.ts";

let ctx: TestDb;
let tenant_id: string;
let connector_id: string;
beforeAll(async () => {
  ctx = await createTestDb("mcp-skill-import");
  tenant_id = (await seedTenant(ctx.db, { slug: "skill-import", display_name: "Skill import" })).id;
  connector_id = (
    await seedMcpConnector(ctx.db, {
      tenant_id,
      slug: "skill-source",
      url: "https://skills.example.test/mcp",
    })
  ).id;
});
afterAll(async () => ctx.cleanup());
const skill_md = "---\nname: example-skill\ndescription: Example\n---\n\nUse it safely.\n";
describe("external MCP skill import", () => {
  test("is idempotent and refuses an oversized package before persistence", async () => {
    const input = {
      connector_id,
      uri: "skill://example-id/1/example-skill/SKILL.md",
      skill_md,
      resources: [],
    };
    expect(
      (await importExternalMcpSkillPackage(ctx.db, tenant_id, null, undefined, input)).kind,
    ).toBe("imported");
    expect(
      (await importExternalMcpSkillPackage(ctx.db, tenant_id, null, undefined, input)).kind,
    ).toBe("unchanged");
    await expect(
      importExternalMcpSkillPackage(ctx.db, tenant_id, null, undefined, {
        ...input,
        resources: Array.from({ length: 65 }, (_, i) => ({
          path: `references/${i}`,
          media_type: "text/plain",
          content_base64: "eA==",
        })),
      }),
    ).rejects.toThrow("too many resources");
  });
});
