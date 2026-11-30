import { z } from "@hono/zod-openapi";
import { can } from "../../rbac/index.ts";
import { getSkill } from "../../skills/index.ts";
import { rankCatalog } from "../../utils/index.ts";
import { defineOperation, isRejection, reject } from "./index.ts";

const Input = z
  .object({
    id: z.string().uuid(),
    compare_without_skill: z.boolean().optional(),
    example: z.string().trim().min(1).max(16000),
    expected_version: z.number().int().positive().optional(),
  })
  .openapi("SkillPreviewInput");

const Result = z
  .object({
    id: z.string(),
    version: z.number(),
    selection_signals: z.array(z.string()),
    result: z.string(),
    baseline: z.object({ result: z.string(), model: z.string() }).optional(),
    model: z.string(),
  })
  .openapi("SkillPreviewResult");

export const previewSkillOperation = defineOperation<z.infer<typeof Input>, z.infer<typeof Result>>(
  {
    id: "skill.preview",
    summary: "Try a skill on sample input without executing tools",
    permission: "skill:read",
    effect: "read",
    async handler(scope, input) {
      if (!scope.principal) return reject.unauthorized();
      const decision = await can(scope.db, {
        tenant_id: scope.tenant_id,
        principal: scope.principal,
        permission: "skill:read",
        resource: { type: "skill", id: input.id },
      });
      if (!decision.allow) return reject.forbidden("skill:read required");
      const skill = await getSkill(scope.tenant_id, input.id, scope.db);
      if (!skill) return reject.notFound("skill");
      if (input.expected_version !== undefined && skill.version !== input.expected_version)
        return reject.conflict("Skill changed since review");
      const ranked = rankCatalog(input.example, [skill], (s) => ({
        identity: [s.title, s.slug],
        description: [s.description],
        category: [s.category],
      }));
      const { invoke } = await import("../../llm/index.ts");
      const run = (instructions: string) =>
        invoke(
          {
            flow: "workflow_step",
            tenant_id: scope.tenant_id,
            principal: scope.principal,
            system:
              "Apply the supplied working instructions to the sample using only its supplied data. Return the actual example result in the user's language. Never claim an external action occurred.",
            user_turns: [
              {
                role: "user",
                content: JSON.stringify({ instructions, sample: input.example }),
              },
            ],
            max_output_tokens: 1600,
            telemetry_metadata: {
              purpose: "skill_preview",
              skill_id: skill.id,
              skill_version: skill.version,
            },
          },
          scope.db,
        );
      const reply = await run(skill.body);
      const baseline = input.compare_without_skill ? await run("") : null;
      return {
        ...(baseline ? { baseline: { result: baseline.text, model: baseline.model_used } } : {}),
        id: skill.id,
        version: skill.version,
        selection_signals: ranked[0]?.reasons.map((r) => `${r.field}:${r.term}`) ?? [],
        result: reply.text,
        model: reply.model_used,
      };
    },
    http: {
      method: "post",
      path: "/v1/skills/preview",
      tags: ["skills"],
      body: Input,
      response: Result,
      errors: { 403: "Forbidden", 404: "Not found", 409: "Skill changed" },
      toInput: ({ json }) => Input.parse(json),
      toBody: (r) => r,
    },
    tool: {
      name: "preview_skill",
      description:
        "Try one skill version on supplied sample data. Returns catalog match signals and a model-generated example result; no external tools run.",
      input: Input,
      gate: "enforced",
      permission: { resourceType: "skill", resourceIdArg: "id" },
      toInput: (raw) => Input.parse(raw),
      toResult: (r) =>
        isRejection(r) ? { ok: false, data: { error: r.code } } : { ok: true, data: r },
    },
  },
);
