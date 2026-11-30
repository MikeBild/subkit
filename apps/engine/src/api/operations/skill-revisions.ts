import { z } from "@hono/zod-openapi";
import { AuditAction } from "../../audit/index.ts";
import { lockCatalogVocabulary, skillResources, skillRevisionBases } from "../../db/index.ts";
import { can } from "../../rbac/index.ts";
import {
  activateSkill,
  archiveSkill,
  CreateSkillSchema,
  createSkill,
  getSkill,
  listResourceFiles,
  revisionBase,
  type Skill,
  SkillSchema,
  updateSkill,
} from "../../skills/index.ts";
import { IdParam } from "../common-schemas.ts";
import { defineOperation, isRejection, type OperationScope, reject } from "./index.ts";

const Version = z
  .object({ expected_version: z.number().int().positive() })
  .openapi("ReviewedSkillVersion");
const Input = Version.merge(IdParam).openapi("SkillRevisionInput");
type Input = z.infer<typeof Input>;

const Changes = CreateSkillSchema.pick({
  title: true,
  description: true,
  body: true,
  examples: true,
  applies_to: true,
}).partial();
const RevisionBody = Version.extend({ changes: Changes.optional() }).openapi("SkillRevisionBody");
const RevisionInput = RevisionBody.merge(IdParam).openapi("SkillRevisionRequest");

async function allowed(scope: OperationScope, id: string, permission: string) {
  return (
    !!scope.principal &&
    (
      await can(scope.db, {
        tenant_id: scope.tenant_id,
        principal: scope.principal,
        permission,
        resource: { type: "skill", id },
      })
    ).allow
  );
}

export const reviseSkillOperation = defineOperation<z.infer<typeof RevisionInput>, Skill>({
  id: "skill.revise",
  summary: "Create a separate draft of this skill version",
  effect: "write",
  permission: "skill:write",
  resource: { type: "skill", param: "id" },
  audit: AuditAction.SKILL_CREATED,
  async handler(scope, input) {
    if (!(await allowed(scope, input.id, "skill:read")))
      return reject.forbidden("skill:read required");
    return scope.db.transaction(async (tx) => {
      await lockCatalogVocabulary(tx, scope.tenant_id);
      const target = await getSkill(scope.tenant_id, input.id, tx);
      if (!target) return reject.notFound("skill");
      if (target.version !== input.expected_version || target.status === "archived")
        return reject.conflict("The active skill changed. Review it again.");
      if (target.status === "draft") {
        if (!input.changes || !Object.keys(input.changes).length) return target;
        return (
          (await updateSkill(
            scope.tenant_id,
            target.id,
            { ...input.changes, expected_version: input.expected_version },
            scope.actor.id,
            tx,
            scope.actor.type,
          )) ?? reject.notFound("skill")
        );
      }
      const draft = await createSkill(
        {
          tenant_id: scope.tenant_id,
          input: {
            scope: target.scope,
            ...(target.connector_id ? { connector_id: target.connector_id } : {}),
            ...(target.workflow_id ? { workflow_id: target.workflow_id } : {}),
            ...input.changes,
            title: input.changes?.title ?? target.title,
            description:
              input.changes?.description === undefined
                ? target.description
                : input.changes.description,
            body: input.changes?.body ?? target.body,
            examples: input.changes?.examples ?? target.examples,
            applies_to: input.changes?.applies_to ?? target.applies_to,
            status: "draft",
          },
          actor_id: scope.actor.id,
          actor_type: scope.actor.type,
        },
        tx,
      );
      const files = await listResourceFiles(tx, scope.tenant_id, target.id, target.version);
      if (files.length)
        await tx.insert(skillResources).values(
          files.map((file) => ({
            ...file,
            tenant_id: scope.tenant_id,
            skill_id: draft.id,
            version: draft.version,
          })),
        );
      await tx.insert(skillRevisionBases).values({
        tenant_id: scope.tenant_id,
        draft_id: draft.id,
        target_id: target.id,
        target_version: target.version,
      });
      return draft;
    });
  },
  http: {
    method: "post",
    path: "/v1/skills/{id}/revisions",
    tags: ["skills"],
    params: IdParam,
    body: RevisionBody,
    response: SkillSchema,
    errors: { 403: "Forbidden", 404: "Not found", 409: "Skill changed" },
    toInput: ({ param, json }) =>
      RevisionInput.parse({ ...(param as object), ...(json as object) }),
    toBody: (r) => r,
  },
  tool: {
    name: "revise_skill",
    description:
      "Save proposed changes to a separate draft of this active version, or revise an existing draft.",
    input: RevisionInput,
    gate: "enforced",
    toInput: (r) => RevisionInput.parse(r),
    toResult: (r) =>
      isRejection(r)
        ? { ok: false, data: { error: r.code } }
        : { ok: true, data: { draft: r, cockpit_path: `/cockpit/skills/${r.id}` } },
  },
});

export const publishSkillOperation = defineOperation<Input, Skill>({
  id: "skill.publish",
  summary: "Activate the reviewed draft version",
  effect: "write",
  permission: "skill:activate",
  resource: { type: "skill", param: "id" },
  audit: AuditAction.SKILL_ACTIVATED,
  async handler(scope, input) {
    return scope.db.transaction(async (tx) => {
      await lockCatalogVocabulary(tx, scope.tenant_id);
      const draft = await getSkill(scope.tenant_id, input.id, tx);
      if (!draft) return reject.notFound("skill");
      if (draft.status !== "draft" || draft.version !== input.expected_version)
        return reject.conflict("Draft changed. Review it again.");
      const base = await revisionBase(tx, scope.tenant_id, input.id);
      if (!base)
        return (
          (await activateSkill(scope.tenant_id, draft.id, scope.actor.id, tx, scope.actor.type)) ??
          reject.notFound("skill")
        );
      if (!(await allowed(scope, base.target_id, "skill:activate")))
        return reject.forbidden("Activation permission required on the original skill");
      const target = await getSkill(scope.tenant_id, base.target_id, tx);
      if (!target || target.version !== base.target_version || target.status !== "active")
        return reject.conflict(
          "The original skill changed. Review both versions before publishing.",
        );
      const updated = await updateSkill(
        scope.tenant_id,
        target.id,
        {
          title: draft.title,
          description: draft.description,
          body: draft.body,
          examples: draft.examples,
          applies_to: draft.applies_to,
          expected_version: base.target_version,
        },
        scope.actor.id,
        tx,
        scope.actor.type,
      );
      if (!updated) return reject.notFound("skill");
      await archiveSkill(scope.tenant_id, draft.id, scope.actor.id, tx, scope.actor.type);
      return updated;
    });
  },
  http: {
    method: "post",
    path: "/v1/skills/{id}/publish",
    tags: ["skills"],
    params: IdParam,
    body: Version,
    response: SkillSchema,
    errors: { 403: "Forbidden", 404: "Not found", 409: "Skill changed" },
    toInput: ({ param, json }) => Input.parse({ ...(param as object), ...(json as object) }),
    toBody: (r) => r,
  },
  tool: {
    name: "publish_skill",
    description:
      "Activate this exact reviewed draft after the person confirms the scope and version.",
    input: Input,
    gate: "enforced",
    toInput: (r) => Input.parse(r),
    toResult: (r) =>
      isRejection(r)
        ? { ok: false, data: { error: r.code } }
        : { ok: true, data: { skill: r, cockpit_path: `/cockpit/skills/${r.id}` } },
  },
});

const Review = z
  .object({
    draft: SkillSchema,
    original: SkillSchema.nullable(),
    expected_original_version: z.number().int().positive().nullable(),
    conflict: z.boolean(),
  })
  .openapi("SkillDraftReview");

export const reviewSkillOperation = defineOperation<{ id: string }, z.infer<typeof Review>>({
  id: "skill.review",
  summary: "Compare the draft to its current original",
  permission: "skill:read",
  resource: { type: "skill", param: "id" },
  effect: "read",
  async handler(scope, { id }) {
    const draft = await getSkill(scope.tenant_id, id, scope.db);
    if (draft?.status !== "draft") return reject.notFound("skill draft");
    const base = await revisionBase(scope.db, scope.tenant_id, id);
    if (!base) return { draft, original: null, expected_original_version: null, conflict: false };
    if (!(await allowed(scope, base.target_id, "skill:read")))
      return reject.forbidden("Read permission required on the original skill");
    const original = await getSkill(scope.tenant_id, base.target_id, scope.db);
    return {
      draft,
      original,
      expected_original_version: base.target_version,
      conflict: original?.version !== base.target_version || original.status !== "active",
    };
  },
  http: {
    method: "get",
    path: "/v1/skills/{id}/review",
    tags: ["skills"],
    params: IdParam,
    response: Review,
    toInput: ({ param }) => IdParam.parse(param),
    toBody: (r) => r,
  },
});
