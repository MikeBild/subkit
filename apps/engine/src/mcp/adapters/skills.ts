import { createHash } from "node:crypto";
import {
  GetSkillRequestParamsSchema,
  GetSkillResultSchema,
  ListSkillsRequestParamsSchema,
  ListSkillsResultSchema,
  SKILLS_EXTENSION_ID,
} from "@modelcontextprotocol/core/ext/skills";
import { ProtocolError, ProtocolErrorCode, type Server } from "@modelcontextprotocol/server";
import type { ResolvedPrincipal } from "../../auth/index.ts";
import type { Db } from "../../db/index.ts";
import { can, resourceAccess } from "../../rbac/index.ts";
import {
  getSkill,
  listPublishedSkillsAfter,
  listResourceFiles,
  readSkillResource,
  renderSkillDocument,
  resourcePath,
  type Skill,
} from "../../skills/index.ts";
import { isUuid } from "../../utils/index.ts";

const cache = { ttlMs: 30_000, cacheScope: "private" as const };
const PAGE_SIZE = 16;

function frontmatter(skill: Skill) {
  const slug = skill.slug ?? "";
  return {
    name: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length <= 64 ? slug : skill.id,
    description: [...(skill.description?.trim() || skill.title)].slice(0, 1024).join(""),
  };
}

function rootUri(skill: Skill) {
  return `skill://${skill.id}/${skill.version}/${frontmatter(skill).name}/`;
}

function document(skill: Skill) {
  const { name, description } = frontmatter(skill);
  return renderSkillDocument(name, description, skill.body);
}

async function visiblePublishedSkill(db: Db, principal: ResolvedPrincipal, uri: string) {
  const id = /^skill:\/\/([^/]+)\//.exec(uri)?.[1];
  if (!id || !isUuid(id)) return null;
  const skill = await getSkill(principal.tenant_id, id, db);
  if (skill?.status !== "active" || !skill.mcp_published || !uri.startsWith(rootUri(skill)))
    return null;
  const decision = await can(db, {
    tenant_id: principal.tenant_id,
    principal,
    permission: "skill:read",
    resource: { type: "skill", id },
  });
  return decision.allow ? skill : null;
}

function descriptor(uri: string, bytes: Buffer) {
  return {
    uri,
    digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    size: bytes.byteLength,
  };
}

async function skillEntry(db: Db, skill: Skill, tenant: string) {
  const base = rootUri(skill);
  const uri = `${base}SKILL.md`;
  const files = await listResourceFiles(db, tenant, skill.id, skill.version);
  return {
    uri,
    frontmatter: frontmatter(skill),
    resources: [
      descriptor(uri, Buffer.from(document(skill))),
      ...files.map((file) =>
        descriptor(base + file.path, Buffer.from(file.content_base64, "base64")),
      ),
    ],
  };
}

export async function readPublishedSkillResource(
  db: Db,
  principal: ResolvedPrincipal,
  uri: string,
) {
  const skill = await visiblePublishedSkill(db, principal, uri);
  if (!skill) return null;
  const path = uri.slice(rootUri(skill).length);
  if (path === "SKILL.md") return { mimeType: "text/markdown", text: document(skill) };
  if (!resourcePath.safeParse(path).success) return null;
  const file = await readSkillResource(db, principal.tenant_id, skill.id, skill.version, path);
  return file ? { mimeType: file.media_type, blob: file.content_base64 } : null;
}

export function registerSkillsCapability({
  server,
  db,
  principal,
}: {
  server: Server;
  db: Db;
  principal: ResolvedPrincipal;
}): void {
  server.registerCapabilities({ extensions: { [SKILLS_EXTENSION_ID]: {} } });
  server.setRequestHandler(
    "skills/list",
    { params: ListSkillsRequestParamsSchema, result: ListSkillsResultSchema },
    async ({ cursor }) => {
      if (cursor !== undefined && !isUuid(cursor))
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, "Invalid skills cursor");
      const access = await resourceAccess(db, {
        tenant_id: principal.tenant_id,
        principal,
        permission: "skill:read",
        resource_type: "skill",
        quiet: true,
      });
      const visible: Skill[] = [];
      let after = cursor;
      while (access.any && visible.length <= PAGE_SIZE) {
        const rows = await listPublishedSkillsAfter(db, principal.tenant_id, after, PAGE_SIZE + 1);
        visible.push(...rows.filter((row) => access.allows(row.id)));
        if (rows.length <= PAGE_SIZE) break;
        after = rows.at(-1)!.id;
      }
      const page = visible.slice(0, PAGE_SIZE);
      return {
        ...cache,
        skills: await Promise.all(page.map((s) => skillEntry(db, s, principal.tenant_id))),
        ...(visible.length > PAGE_SIZE ? { nextCursor: page.at(-1)!.id } : {}),
      };
    },
  );
  server.setRequestHandler(
    "skills/get",
    { params: GetSkillRequestParamsSchema, result: GetSkillResultSchema },
    async ({ uri }) => {
      const skill = await visiblePublishedSkill(db, principal, uri);
      if (!skill || uri !== `${rootUri(skill)}SKILL.md`)
        throw new ProtocolError(ProtocolErrorCode.ResourceNotFound, "Skill unavailable");
      return { ...cache, skill: await skillEntry(db, skill, principal.tenant_id) };
    },
  );
}
