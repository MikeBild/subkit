import {
  asRunManifest,
  type RunManifest,
  type RunRule,
  type RunSummary,
  runRuleFor,
} from "@shared/run-rules.ts";
import { and, eq, isNull } from "drizzle-orm";
import type { Executor } from "./client.ts";
import { users } from "./schema/identity.ts";
import { workflowExecutionAuthorities, workflows, workflowVersions } from "./schema/workflows.ts";

interface RunWorkflow {
  readonly id: string;
  readonly lifecycle: string;
  readonly current_version_id: string | null;
}

export interface RunRulePorts {
  readonly prodSummary: (
    db: Executor,
    tenant_id: string,
    workflow: RunWorkflow,
  ) => Promise<RunSummary | null>;
  readonly currentManifest: (
    db: Executor,
    input: {
      tenant_id: string;
      workflow_id: string;
      workflow_version_id: string;
      execution_environment: "prod";
    },
  ) => Promise<unknown>;
}

async function currentManifest(
  db: Executor,
  tenant_id: string,
  workflow: RunWorkflow,
  ports: RunRulePorts,
): Promise<RunManifest | null> {
  if (!workflow.current_version_id) return null;
  try {
    return asRunManifest(
      await ports.currentManifest(db, {
        tenant_id,
        workflow_id: workflow.id,
        workflow_version_id: workflow.current_version_id,
        execution_environment: "prod",
      }),
    );
  } catch {
    return null;
  }
}

export async function readRunRules(
  db: Executor,
  tenant_id: string,
  ports: RunRulePorts,
): Promise<RunRule[]> {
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
    const summary = await ports.prodSummary(db, tenant_id, workflow);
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
      current: summary.ready_for_new_run
        ? null
        : await currentManifest(db, tenant_id, workflow, ports),
    });
    if (row) rows.push(row);
  }
  return rows.sort(
    (a, b) =>
      a.state.localeCompare(b.state) || a.workflow_name.localeCompare(b.workflow_name, "en"),
  );
}
