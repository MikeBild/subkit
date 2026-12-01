import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { ListSkillsResultSchema } from "@modelcontextprotocol/core/ext/skills";
import { Server } from "@modelcontextprotocol/server";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { skillResources, skills } from "../../db/schema/index.ts";
import { createEngineCtx, type EngineTestCtx } from "../../execution/tests/setup.ts";
import { registerSkillsCapability } from "../adapters/skills.ts";
import { discoverMcpSkills } from "../client/session.ts";
import { registerResourcesCapability } from "./resources.ts";

let ctx: EngineTestCtx;
let principal: ResolvedPrincipal;
let denied: ResolvedPrincipal;
let nestedSkillUri = "";

async function connect(as: ResolvedPrincipal) {
  const server = new Server({ name: "skills-surface", version: "0.0.0" });
  registerSkillsCapability({ server, db: ctx.testDb.db, principal: as });
  registerResourcesCapability({ server, db: ctx.testDb.db, principal: as });
  const client = new Client({ name: "skills-surface-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    skills: new SkillsClient(client, { skipInvalid: false }),
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

beforeAll(async () => {
  ctx = await createEngineCtx("mcp-skills-surface");
  principal = {
    tenant_id: ctx.tenantId,
    id: "00000000-0000-4000-8000-000000000151",
    kind: "user",
    provider: "test",
    roles: ["admin"],
  };
  denied = { ...principal, id: "00000000-0000-4000-8000-000000000152", roles: [] };
  const rows = await ctx.testDb.db
    .insert(skills)
    .values(
      Array.from({ length: 18 }, (_, index) => ({
        tenant_id: ctx.tenantId,
        scope: "global" as const,
        title: `Published skill ${String(index).padStart(2, "0")}`,
        slug: `published-skill-${String(index).padStart(2, "0")}`,
        body: `Body ${index}`,
        lifecycle: "active" as const,
        version: 1,
        mcp_published: true,
      })),
    )
    .returning({ id: skills.id, slug: skills.slug, version: skills.version });
  const nested = rows.find((row) => row.slug === "published-skill-00");
  if (!nested?.slug) throw new Error("nested published skill missing");
  nestedSkillUri = `skill://${nested.id}/${nested.version}/${nested.slug}/SKILL.md`;
  await ctx.testDb.db.insert(skillResources).values({
    tenant_id: ctx.tenantId,
    skill_id: nested.id,
    version: 1,
    path: "references/nested/guide.md",
    media_type: "text/markdown",
    content_base64: Buffer.from("nested reference content").toString("base64"),
  });
});

afterAll(async () => {
  await ctx.cleanup();
});

test("published skills use the SDK list/get/read surface with pagination and nested resources", async () => {
  const connected = await connect(principal);
  try {
    const first = await connected.client.request(
      { method: "skills/list", params: {} },
      ListSkillsResultSchema,
    );
    expect(first.skills).toHaveLength(16);
    expect(first.nextCursor).toBeDefined();
    const second = await connected.client.request(
      { method: "skills/list", params: { cursor: first.nextCursor } },
      ListSkillsResultSchema,
    );
    expect(second.skills).toHaveLength(2);
    const all = await connected.skills.list();
    expect(all.skills).toHaveLength(18);
    const listed = all.skills.find((skill) => skill.uri === nestedSkillUri);
    expect(listed).toBeDefined();
    const { skill } = await connected.skills.get(nestedSkillUri);
    if (!Array.isArray(skill.resources)) throw new Error("expected static skill resources");
    expect(skill.resources.map((resource) => resource.uri)).toContain(
      nestedSkillUri.replace("SKILL.md", "references/nested/guide.md"),
    );
    const markdown = await connected.skills.read(skill);
    expect(markdown.text).toContain("Body 0");
    const nested = await connected.skills.read(
      skill,
      nestedSkillUri.replace("SKILL.md", "references/nested/guide.md"),
    );
    expect(nested.verified).toBe(true);
    const packages = await discoverMcpSkills(connected.client);
    expect(packages.find((item) => item.uri === nestedSkillUri)?.resources).toContainEqual({
      path: "references/nested/guide.md",
      media_type: "text/markdown",
      content_base64: Buffer.from("nested reference content").toString("base64"),
    });
    expect(new TextDecoder().decode(nested.bytes)).toBe("nested reference content");
  } finally {
    await connected.close();
  }
});

test("ACL hides published skills and their resources from a principal without skill:read", async () => {
  const connected = await connect(denied);
  try {
    const listed = await connected.skills.list();
    expect(listed.skills).toEqual([]);
    await expect(connected.skills.get(nestedSkillUri)).rejects.toMatchObject({ code: -32602 });
    await expect(
      connected.client.readResource({
        uri: nestedSkillUri.replace("SKILL.md", "references/nested/guide.md"),
      }),
    ).rejects.toMatchObject({ code: -32602 });
  } finally {
    await connected.close();
  }
});
