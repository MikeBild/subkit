import { z } from "@hono/zod-openapi";
import { AuditAction } from "../../audit/index.ts";
import { lockCatalogVocabulary, skillResources } from "../../db/index.ts";
import { can } from "../../rbac/index.ts";
import {
  createSkill,
  getSkill,
  getSkillBySlug,
  listResourceFiles,
  listResourceManifest,
  PortableSkill,
  parseSkillDocument,
  ResourceFile,
  readSkillResource,
  renderSkillDocument,
  resourcePath,
} from "../../skills/index.ts";
import { IdParam } from "../common-schemas.ts";
import { defineOperation, isRejection, reject } from "./index.ts";

const Import = PortableSkill.safeExtend({ preview: z.boolean().default(true) });
const ImportResult = z
  .object({
    name: z.string(),
    description: z.string(),
    paths: z.array(z.string()),
    conflict: z.boolean(),
    draft_id: z.string().uuid().nullable(),
  })
  .openapi("SkillPackageImportResult");
export const importSkillPackage = defineOperation<
  z.infer<typeof Import>,
  z.infer<typeof ImportResult>
>({
  id: "skill.import_package",
  summary: "Inspect or import a portable skill as a draft",
  permission: "skill:write",
  effect: "write",
  audit: AuditAction.SKILL_CREATED,
  async handler(scope, input) {
    let doc: ReturnType<typeof parseSkillDocument>;
    try {
      doc = parseSkillDocument(input.skill_md);
    } catch {
      return reject.badRequest("Invalid SKILL.md name, description or instructions");
    }
    const { name, description, body } = doc;
    return scope.db.transaction(async (tx) => {
      await lockCatalogVocabulary(tx, scope.tenant_id);
      const conflict = !!(await getSkillBySlug(scope.tenant_id, name, tx));
      const info = {
        name,
        description,
        paths: input.resources.map((f) => f.path),
        conflict,
        draft_id: null,
      };
      if (input.preview) return info;
      if (conflict) return reject.conflict("A skill already uses this name");
      const draft = await createSkill(
        {
          tenant_id: scope.tenant_id,
          actor_id: scope.actor.id,
          actor_type: scope.actor.type,
          slug: name,
          input: { scope: "global", title: name, description, body, status: "draft" },
        },
        tx,
      );
      if (input.resources.length)
        await tx.insert(skillResources).values(
          input.resources.map((f) => ({
            ...f,
            tenant_id: scope.tenant_id,
            skill_id: draft.id,
            version: draft.version,
          })),
        );
      return { ...info, draft_id: draft.id };
    });
  },
  http: {
    method: "post",
    path: "/v1/skills/import",
    tags: ["skills"],
    body: Import,
    response: ImportResult,
    errors: { 400: "Invalid document", 409: "Name conflict" },
    toInput: ({ json }) => Import.parse(json),
    toBody: (r) => r,
  },
});

const McpSkillImport = z.object({ connector_id: z.string().uuid() });
const McpSkillImportResult = z.object({
  imported: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
  draft_ids: z.array(z.string().uuid()),
});

export const discoverMcpSkillsOperation = defineOperation<
  z.infer<typeof McpSkillImport>,
  z.infer<typeof McpSkillImportResult>
>({
  id: "skill.discover_mcp",
  summary: "Discover a connector's verified MCP Skills as drafts",
  audit: AuditAction.SKILL_CREATED,
  permission: "skill:write",
  effect: "write",
  async handler(scope, input) {
    if (!scope.principal) return reject.unauthorized();
    const access = await can(scope.db, {
      tenant_id: scope.tenant_id,
      principal: scope.principal,
      permission: "connector:read",
      resource: { type: "connector", id: input.connector_id },
    });
    if (!access.allow) return reject.forbidden("connector:read required");
    const imported = await (await import("../../mcp/index.ts")).discoverAndImportMcpSkills({
      db: scope.db,
      tenant_id: scope.tenant_id,
      connector_id: input.connector_id,
      actor_id: scope.actor.id,
      actor_type: scope.actor.type,
      request_source: "api",
    });
    return {
      imported: imported.filter((item) => item.kind === "imported").length,
      updated: imported.filter((item) => item.kind === "updated").length,
      unchanged: imported.filter((item) => item.kind === "unchanged").length,
      draft_ids: imported.map((item) => item.skill.id),
    };
  },
  http: {
    method: "post",
    path: "/v1/skills/discover-mcp",
    tags: ["skills"],
    body: McpSkillImport,
    response: McpSkillImportResult,
    toInput: ({ json }) => McpSkillImport.parse(json),
    toBody: (result) => result,
  },
});

export const exportSkillPackage = defineOperation<{ id: string }, z.infer<typeof PortableSkill>>({
  id: "skill.export_package",
  summary: "Export the current instructions and bundled files",
  permission: "skill:read",
  resource: { type: "skill", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    const s = await getSkill(scope.tenant_id, id, scope.db);
    if (!s) return reject.notFound("skill");
    const files = await listResourceFiles(scope.db, scope.tenant_id, id, s.version);
    const description = s.description?.trim() || s.title;
    if (description.length > 1024)
      return reject.badRequest(
        "Shorten the skill description to 1024 characters before exporting.",
      );
    return {
      skill_md: renderSkillDocument(s.slug ?? id, description, s.body),
      resources: files,
    };
  },
  http: {
    method: "get",
    path: "/v1/skills/{id}/package",
    tags: ["skills"],
    params: IdParam,
    response: PortableSkill,
    toInput: ({ param }) => IdParam.parse(param),
    toBody: (r) => r,
  },
});

const Params = IdParam.extend({ version: z.coerce.number().int().positive() });
const Manifest = z.object({ files: z.array(ResourceFile.omit({ content_base64: true })) });
export const listSkillResources = defineOperation<z.infer<typeof Params>, z.infer<typeof Manifest>>(
  {
    id: "skill.resource_list",
    summary: "List the files available to a skill version",
    permission: "skill:read",
    resource: { type: "skill", param: "id" },
    effect: "read",
    async handler(scope, { id, version }) {
      const skill = await getSkill(scope.tenant_id, id, scope.db);
      if (!skill || version > skill.version) return reject.notFound("skill version");
      return { files: await listResourceManifest(scope.db, scope.tenant_id, id, version) };
    },
    http: {
      method: "get",
      path: "/v1/skills/{id}/versions/{version}/resources",
      tags: ["skills"],
      params: Params,
      response: Manifest,
      toInput: ({ param }) => Params.parse(param),
      toBody: (r) => r,
    },
  },
);

const Query = z.object({ path: resourcePath });
export const fetchSkillResource = defineOperation<
  z.infer<typeof Params> & z.infer<typeof Query>,
  z.infer<typeof ResourceFile>
>({
  id: "skill.resource_get",
  summary: "Read one resource of a skill version",
  permission: "skill:read",
  resource: { type: "skill", param: "id" },
  effect: "read",
  async handler(scope, { id, version, path }) {
    const skill = await getSkill(scope.tenant_id, id, scope.db);
    if (!skill || version > skill.version) return reject.notFound("skill version");
    return (
      (await readSkillResource(scope.db, scope.tenant_id, id, version, path)) ??
      reject.notFound("skill resource")
    );
  },
  http: {
    method: "get",
    path: "/v1/skills/{id}/versions/{version}/resource",
    tags: ["skills"],
    params: Params,
    query: Query,
    response: ResourceFile,
    toInput: ({ param, query }) => ({ ...Params.parse(param), ...Query.parse(query) }),
    toBody: (r) => r,
  },
  tool: {
    name: "read_skill_resource",
    description:
      "Read one named reference or asset from the loaded skill version. Use the resource manifest returned by load_skill.",
    input: Params.merge(Query),
    gate: "enforced",
    toInput: (r) => Params.merge(Query).parse(r),
    toResult: (r) =>
      isRejection(r) ? { ok: false, data: { error: r.code } } : { ok: true, data: r },
  },
});
