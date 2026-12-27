import { and, eq, isNull } from "drizzle-orm";
import {
  type Executor,
  users,
  workflowExecutionAuthorities,
  workflows,
  workflowVersions,
} from "../../db/index.ts";
import { asRunManifest, type RunManifest, type RunRule, runRuleFor } from "../core/run-rules.ts";
import { previewWorkflowAuthority } from "../execution-authorities.ts";
import { workflowExecutionEnvironment } from "../execution-environment.ts";
import { resolveWorkflowByIdOrSlug } from "../lookup.ts";
import { loadWorkflowAuthorityEnvironments } from "./authority-environment-summary.ts";

async function currentManifest(
  db: Executor,
  tenant_id: string,
  workflow: { id: string; current_version_id: string | null },
): Promise<RunManifest | null> {
  if (!workflow.current_version_id) return null;
  try {
    const preview = await previewWorkflowAuthority(
      {
        tenant_id,
        workflow_id: workflow.id,
        workflow_version_id: workflow.current_version_id,
        execution_environment: "prod",
      },
      db,
    );
    return asRunManifest(preview.manifest);
  } catch {
    return null;
  }
}

/** One Run row per workflow whose production approval is confirmed or asks again. */
export async function readRunRules(db: Executor, tenant_id: string): Promise<RunRule[]> {
  const listed = await db
    .selectDistinct({
      id: workflows.id,
      name: workflows.name,
      lifecycle: workflows.lifecycle,
      current_version_id: workflows.current_version_id,
    })
    .from(workflowExecutionAuthorities)
    .innerJoin(
      workflows,
      and(
        eq(workflows.tenant_id, workflowExecutionAuthorities.tenant_id),
        eq(workflows.id, workflowExecutionAuthorities.workflow_id),
      ),
    )
    .where(
      and(
        eq(workflowExecutionAuthorities.tenant_id, tenant_id),
        eq(workflowExecutionAuthorities.execution_environment, "prod"),
        isNull(workflows.deleted_at),
      ),
    );
  const rows: RunRule[] = [];
  for (const workflow of listed) {
    const summary = (await loadWorkflowAuthorityEnvironments(db, tenant_id, workflow)).prod;
    if (!summary?.authority_id) continue;
    const [record] = await db
      .select()
      .from(workflowExecutionAuthorities)
      .where(
        and(
          eq(workflowExecutionAuthorities.tenant_id, tenant_id),
          eq(workflowExecutionAuthorities.id, summary.authority_id),
        ),
      )
      .limit(1);
    if (!record) continue;
    const [person] = await db
      .select({ name: users.display_name, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.tenant_id, tenant_id),
          eq(users.id, record.created_by),
          isNull(users.deleted_at),
        ),
      )
      .limit(1);
    const [current] = workflow.current_version_id
      ? await db
          .select({ version: workflowVersions.version })
          .from(workflowVersions)
          .where(
            and(
              eq(workflowVersions.tenant_id, tenant_id),
              eq(workflowVersions.id, workflow.current_version_id),
            ),
          )
          .limit(1)
      : [];
    const row = runRuleFor({
      summary,
      record,
      workflow: { id: workflow.id, name: workflow.name, current_version: current?.version ?? null },
      people: new Map(person ? [[record.created_by, person.name || person.email]] : []),
      current: summary.ready_for_new_run ? null : await currentManifest(db, tenant_id, workflow),
    });
    if (row) rows.push(row);
  }
  return rows.sort(
    (a, b) =>
      a.state.localeCompare(b.state) || a.workflow_name.localeCompare(b.workflow_name, "en"),
  );
}

/** The approval a workflow run's confirmation names: the one its summary chooses, else the workflow. */
export async function runRuleIdFor(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  environment: "dev" | "prod",
): Promise<string> {
  const [workflow] = await db
    .select({
      id: workflows.id,
      lifecycle: workflows.lifecycle,
      current_version_id: workflows.current_version_id,
    })
    .from(workflows)
    .where(and(eq(workflows.tenant_id, tenant_id), eq(workflows.id, workflow_id)))
    .limit(1);
  if (!workflow) return workflow_id;
  const summary = (await loadWorkflowAuthorityEnvironments(db, tenant_id, workflow))[environment];
  return summary?.authority_id ?? workflow_id;
}

/** `run_workflow` by slug or id, as MCP and the API call it: the Run row its confirmation names. */
export async function runRuleIdForRef(
  db: Executor,
  tenant_id: string,
  args: Record<string, unknown>,
): Promise<string | undefined> {
  const ref = typeof args.workflow === "string" && args.workflow ? args.workflow : null;
  if (!ref) return undefined;
  const workflow = await resolveWorkflowByIdOrSlug(db, tenant_id, ref);
  if (!workflow) return undefined;
  const environment =
    args.environment === "dev" || args.environment === "prod"
      ? args.environment
      : await workflowExecutionEnvironment(db, tenant_id, workflow.id);
  return runRuleIdFor(db, tenant_id, workflow.id, environment);
}
