import type { SetupJob } from "@shared/setup-jobs.ts";
import type { WorkspaceLanguage } from "@shared/workspace-language.ts";
import { browserSessionForPrincipal, type ResolvedPrincipal } from "../auth/index.ts";
import type { Executor } from "../db/index.ts";
import { endUserMayStartSavedWorkflow, principalHolds } from "../rbac/index.ts";
import {
  annotateRuntime,
  getWorkflowBySlug,
  getWorkflowDraft,
  mayGrantWorkflowAuthority,
  WorkflowDefSchema,
  workflowJsonDigest,
  workflowRunAuthority,
} from "../workflows/index.ts";
import { sampleWorkflow } from "./sample-workflow.ts";

export async function setupSampleActions(
  db: Executor,
  principal: ResolvedPrincipal,
  job: SetupJob,
  request: Request,
  language: WorkspaceLanguage,
) {
  const sample = sampleWorkflow(job, language);
  const saved = await getWorkflowBySlug(principal.tenant_id, sample.slug, db);
  if (!saved) {
    if (!(await browserSessionForPrincipal(request, principal))) return null;
    const canSave = await principalHolds(db, principal, "workflow:write");
    return canSave ? { sample_to_save: WorkflowDefSchema.parse(sample) } : null;
  }
  if (!endUserMayStartSavedWorkflow(principal, saved.id)) return null;
  for (const permission of ["workflow:read", "workflow:run"]) {
    if (!(await principalHolds(db, principal, permission, { type: "workflow", id: saved.id })))
      return null;
  }
  const inactive = !saved.current_version_id;
  if (inactive && saved.lifecycle !== "draft") return null;
  if (!inactive && (saved.invalid || saved.lifecycle !== "active")) return null;
  const draft = inactive ? await getWorkflowDraft(principal.tenant_id, saved.id, db) : null;
  const version = saved.current_version_id ?? draft?.version_id;
  const actual = WorkflowDefSchema.safeParse(inactive ? draft?.definition : saved.definition);
  if (!version || !actual.success) return null;
  const expected = WorkflowDefSchema.parse({
    ...sample,
    name: actual.data.name,
    description: actual.data.description,
  });
  if (workflowJsonDigest(annotateRuntime(expected)) !== workflowJsonDigest(actual.data))
    return null;
  const target = { workflow_id: saved.id, version_id: version };
  if (!inactive && (await workflowRunAuthority(db, saved)).dev === "live_run_allowed")
    return { approved_sample_run: target };
  if (
    (await browserSessionForPrincipal(request, principal)) &&
    (await mayGrantWorkflowAuthority(db, principal, saved.id))
  )
    return {
      sample_for_review: {
        ...target,
        ...(inactive ? { activation: { expected_current_version_id: null } } : {}),
      },
    };
  return null;
}
