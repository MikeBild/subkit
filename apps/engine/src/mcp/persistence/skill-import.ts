import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { AuditActorType } from "../../audit/index.ts";
import type { Executor } from "../../db/index.ts";
import { externalMcpSkillImports, skillResources } from "../../db/index.ts";
import {
  createSkill,
  getSkill,
  parseSkillDocument,
  ResourceFile,
  type Skill,
  updateSkill,
} from "../../skills/index.ts";
import { getMcpConnector } from "../client/registry.ts";

export interface ExternalMcpSkillPackage {
  connector_id: string;
  uri: string;
  skill_md: string;
  resources: unknown;
}

export interface ExternalMcpSkillImportResult {
  kind: "imported" | "updated" | "unchanged";
  package_digest: string;
  skill: Skill;
}

function packageDigest(
  skillMd: string,
  resources: Array<{ path: string; content_base64: string }>,
): string {
  const canonical = JSON.stringify({
    skill_md: skillMd.replaceAll("\r\n", "\n"),
    resources: resources
      .map((resource) => ({ path: resource.path, content_base64: resource.content_base64 }))
      .sort((a, b) => a.path.localeCompare(b.path)),
  });
  return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}

export async function importExternalMcpSkillPackage(
  db: Executor,
  tenant_id: string,
  actor_id: string | null,
  actor_type: AuditActorType | undefined,
  input: ExternalMcpSkillPackage,
): Promise<ExternalMcpSkillImportResult> {
  const connector = await getMcpConnector(db, tenant_id, input.connector_id);
  if (!connector?.enabled) throw new Error("MCP connector not found or disabled");
  if (!URL.canParse(input.uri)) throw new Error("external MCP skill has an invalid URI");
  const document = parseSkillDocument(input.skill_md);
  const resources = ResourceFile.array().parse(input.resources);
  if (resources.length > 64) throw new Error("external MCP skill has too many resources");
  const paths = new Set(resources.map((resource) => resource.path));
  if (paths.size !== resources.length)
    throw new Error("external MCP skill has duplicate resources");
  const totalBytes =
    Buffer.byteLength(input.skill_md, "utf8") +
    resources.reduce(
      (sum, resource) => sum + Buffer.from(resource.content_base64, "base64").byteLength,
      0,
    );
  if (Buffer.byteLength(input.skill_md, "utf8") > 512 * 1024 || totalBytes > 4 * 1024 * 1024)
    throw new Error("external MCP skill package exceeds import size limit");
  const digest = packageDigest(input.skill_md, resources);
  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([tenant_id, input.connector_id, input.uri])}, 0))`,
    );
    const existing = await tx
      .select()
      .from(externalMcpSkillImports)
      .where(
        and(
          eq(externalMcpSkillImports.tenant_id, tenant_id),
          eq(externalMcpSkillImports.connector_id, input.connector_id),
          eq(externalMcpSkillImports.skill_uri, input.uri),
        ),
      )
      .limit(1);
    if (existing[0]?.package_digest === digest) {
      const current = await getSkill(tenant_id, existing[0].skill_id, tx);
      if (!current) throw new Error("external MCP skill draft could not be read");
      return { kind: "unchanged", package_digest: digest, skill: current };
    }
    const mapped = existing[0] ? await getSkill(tenant_id, existing[0].skill_id, tx) : null;

    if (
      existing[0] &&
      mapped?.status === "draft" &&
      new Date(mapped.updated_at).getTime() <= existing[0].updated_at.getTime()
    ) {
      const updated = await updateSkill(
        tenant_id,
        mapped.id,
        {
          title: document.name,
          description: document.description,
          body: document.body,
          expected_version: mapped.version,
        },
        actor_id,
        tx,
        actor_type,
      );
      if (!updated) throw new Error("external MCP skill draft could not be updated");
      await tx.delete(skillResources).where(eq(skillResources.skill_id, updated.id));
      if (resources.length)
        await tx.insert(skillResources).values(
          resources.map((resource) => ({
            ...resource,
            tenant_id,
            skill_id: updated.id,
            version: updated.version,
          })),
        );
      await tx
        .update(externalMcpSkillImports)
        .set({ package_digest: digest, updated_at: new Date() })
        .where(
          and(
            eq(externalMcpSkillImports.tenant_id, tenant_id),
            eq(externalMcpSkillImports.connector_id, input.connector_id),
            eq(externalMcpSkillImports.skill_uri, input.uri),
          ),
        );
      return { kind: "updated", package_digest: digest, skill: updated };
    }
    const draft = await createSkill(
      {
        tenant_id,
        actor_id,
        ...(actor_type ? { actor_type } : {}),
        input: {
          scope: "connector",
          connector_id: input.connector_id,
          title: document.name,
          description: document.description,
          body: document.body,
          status: "draft",
        },
      },
      tx,
    );
    if (resources.length) {
      await tx.insert(skillResources).values(
        resources.map((resource) => ({
          ...resource,
          tenant_id,
          skill_id: draft.id,
          version: draft.version,
        })),
      );
    }
    await tx
      .insert(externalMcpSkillImports)
      .values({
        tenant_id,
        connector_id: input.connector_id,
        skill_uri: input.uri,
        package_digest: digest,
        skill_id: draft.id,
        updated_at: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          externalMcpSkillImports.tenant_id,
          externalMcpSkillImports.connector_id,
          externalMcpSkillImports.skill_uri,
        ],
        set: { package_digest: digest, skill_id: draft.id, updated_at: new Date() },
      });
    return { kind: "imported", package_digest: digest, skill: draft };
  });
}
