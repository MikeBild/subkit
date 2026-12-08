import { recommendEnvironment } from "@shared/approval-choice.ts";
import {
  automationEnvironment,
  automationEnvironmentDecision,
  automationEnvironmentUndecided,
  automationState,
  type WorkflowAuthority,
} from "@shared/workflow-automation.ts";
import {
  type WorkflowOperatingStatus,
  workflowOperatingStatus,
} from "@shared/workflow-operating-status.ts";
import {
  deletedConnectorReference,
  type WaitingConnector,
  workflowStrip,
} from "@shared/workflow-strip.ts";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Executor } from "../db/client.ts";
import { withTenantScope } from "../db/index.ts";
import {
  connectors,
  patchCandidates,
  webhooksInbound,
  workflowExecutionAuthorities,
  workflowsSchedules,
} from "../db/schema/index.ts";
import { assessAuthorityEnvironments } from "./authority-environments.ts";
import { observeWorkflowAuthority } from "./authority-observation.ts";
import { previewWorkflowAuthority } from "./execution-authorities.ts";
import { diagnoseWorkflow } from "./gate-diagnosis.ts";
import { factVersion, loadWorkflowReadFacts, type WorkflowReadFacts } from "./read-facts.ts";
import type { WorkflowView } from "./service.ts";

export interface OperatingStatusAccess {
  schedules: boolean;
  hooks: boolean;
  connectors: boolean;
}

export interface WorkflowAuthorityEnvironmentSummary {
  state: WorkflowAuthority["state"];
  ready_for_new_run: boolean;
  authority_id: string | null;
  valid_from: string | null;
  workflow_version_id: string | null;
  version: number | null;
  valid_until: string | null;
  max_runs: number | null;
  remaining_runs: number | null;
}

export type VersionedWorkflowAuthority = WorkflowAuthority & {
  id?: string;
  workflow_version_id?: string;
  version?: number | null;
};

interface WorkflowOperatingState {
  operating_status: WorkflowOperatingStatus;
  authority_environments: Record<"dev" | "prod", WorkflowAuthorityEnvironmentSummary | null>;
}

export function summarizeAuthorityEnvironments(
  authorities: readonly VersionedWorkflowAuthority[] | null,
): WorkflowOperatingState["authority_environments"] {
  const summary: WorkflowOperatingState["authority_environments"] = { dev: null, prod: null };
  for (const environment of ["dev", "prod"] as const) {
    const observed = authorities?.filter(
      (authority) => authority.execution_environment === environment,
    );
    if (!observed?.length) continue;
    const ready = observed.find((authority) => authority.ready_for_new_run);
    const latest = observed[0];
    if (!latest) continue;
    const chosen = ready ?? latest;
    summary[environment] = {
      state: chosen.state,
      ready_for_new_run: ready !== undefined,
      authority_id: chosen.id ?? null,
      valid_from: chosen.valid_from ?? null,
      workflow_version_id: chosen.workflow_version_id ?? null,
      version: chosen.version ?? null,
      valid_until: chosen.valid_until,
      max_runs: chosen.max_runs,
      remaining_runs: chosen.remaining_runs,
    };
  }
  return summary;
}

export async function loadWorkflowOperatingStates(
  db: Executor,
  tenant_id: string,
  views: WorkflowView[],
  access: OperatingStatusAccess,
  now: Date,
): Promise<Map<string, WorkflowOperatingState>> {
  if (!views.length) return new Map();
  const { inspectInboundHookAutomation, inspectScheduleAutomation } = await import(
    "../scheduler/index.ts"
  );
  const { readPatchReadinessBatch } = await import("../self-healing/index.ts");
  const ids = views.map((view) => view.id);
  const hookRows = await withTenantScope(db, tenant_id, (tx) =>
    tx
      .select()
      .from(webhooksInbound)
      .where(
        and(eq(webhooksInbound.tenant_id, tenant_id), inArray(webhooksInbound.workflow_id, ids)),
      ),
  );
  const [scheduleRows, authorityRows, candidates, connectorRows] = await Promise.all([
    access.schedules
      ? db
          .select()
          .from(workflowsSchedules)
          .where(
            and(
              eq(workflowsSchedules.tenant_id, tenant_id),
              inArray(workflowsSchedules.workflow_id, ids),
            ),
          )
      : [],
    db
      .select()
      .from(workflowExecutionAuthorities)
      .where(
        and(
          eq(workflowExecutionAuthorities.tenant_id, tenant_id),
          inArray(workflowExecutionAuthorities.workflow_id, ids),
        ),
      )
      .orderBy(
        desc(workflowExecutionAuthorities.created_at),
        desc(workflowExecutionAuthorities.id),
      ),
    db
      .select()
      .from(patchCandidates)
      .where(
        and(
          eq(patchCandidates.tenant_id, tenant_id),
          inArray(patchCandidates.workflow_id, ids),
          eq(patchCandidates.status, "proposed"),
        ),
      ),
    access.connectors
      ? db
          .select({
            id: connectors.id,
            slug: connectors.slug,
            name: connectors.display_name,
            needs_reauth: connectors.needs_reauth,
            health_state: connectors.health_state,
          })
          .from(connectors)
          .where(and(eq(connectors.tenant_id, tenant_id), isNull(connectors.deleted_at)))
      : [],
  ]);
  let facts: WorkflowReadFacts | undefined;
  try {
    facts = await loadWorkflowReadFacts(db, tenant_id, ids, authorityRows);
  } catch {
    facts = undefined;
  }
  const readiness = await readPatchReadinessBatch(tenant_id, candidates, db);
  const preparedRepairs = new Set(
    candidates
      .filter((_row, index) => readiness[index]?.reviewable && readiness[index]?.review_digest)
      .map((row) => row.workflow_id),
  );
  const result = new Map<string, WorkflowOperatingState>();
  for (const view of views) {
    const schedules = scheduleRows.filter((row) => row.workflow_id === view.id);
    const hooks = hookRows.filter((row) => row.workflow_id === view.id);
    let authorities: VersionedWorkflowAuthority[] | null = [];
    try {
      for (const row of authorityRows.filter((row) => row.workflow_id === view.id)) {
        authorities.push({
          ...(await observeWorkflowAuthority(db, row, view, now, facts)),
          workflow_version_id: row.workflow_version_id,
          version: facts?.versions.get(row.workflow_version_id)?.version ?? null,
        });
      }
    } catch {
      authorities = null;
    }
    const verifiedSchedules = [];
    const verifiedHooks = [];
    if (access.schedules) {
      for (const schedule of schedules) {
        verifiedSchedules.push({
          ...(await inspectScheduleAutomation(schedule, db, facts)),
          cron: schedule.cron,
          timezone: schedule.timezone,
          environment: schedule.execution_mode,
          next_run_at: null,
        });
      }
      if (access.hooks)
        for (const hook of hooks) {
          verifiedHooks.push({
            ...(await inspectInboundHookAutomation(hook, db, facts)),
            slug: hook.slug,
            environment: "prod" as const,
          });
        }
    }
    const inputs = {
      workflow: { ...view, webhooks_active: hooks.filter((hook) => hook.active).length },
      schedules: access.schedules ? schedules : null,
      status: access.schedules
        ? { schedules: verifiedSchedules, inbound_hooks: verifiedHooks }
        : null,
      authorities,
      now: now.getTime(),
    };
    const workflow = facts?.workflows.get(view.id);
    const version_id = workflow?.draft_version_id ?? workflow?.current_version_id;
    const version = facts && version_id ? factVersion(facts, view.id, version_id) : undefined;
    let connectorEnvironment: "dev" | "prod" | null = null;
    if (facts && version && automationEnvironmentUndecided(inputs)) {
      try {
        connectorEnvironment = recommendEnvironment(
          automationEnvironmentDecision(inputs),
          await assessAuthorityEnvironments(db, tenant_id, version.dag),
        ).environment;
      } catch {
        connectorEnvironment = null;
      }
    }
    const environment = automationEnvironment({ ...inputs, connectorEnvironment });
    let diagnosis = null;
    let diagnosisUnavailable = false;
    try {
      diagnosis = await diagnoseWorkflow(
        db,
        tenant_id,
        view.id,
        environment,
        facts
          ? {
              facts: facts.history,
              workflow: workflow ?? null,
              definition: version?.dag ?? null,
              ...(version
                ? {
                    preview: await previewWorkflowAuthority(
                      {
                        tenant_id,
                        workflow_id: view.id,
                        workflow_version_id: version.id,
                        execution_environment: environment,
                      },
                      db,
                      { facts },
                    ),
                  }
                : {}),
            }
          : {},
      );
    } catch {
      diagnosisUnavailable = true;
    }
    const automation = automationState({
      ...inputs,
      connectorEnvironment,
      diagnosis,
      unanswered: { status: false, diagnosis: diagnosisUnavailable },
    });
    let waitingConnector: WaitingConnector | null = deletedConnectorReference(
      view.connector_references,
    );
    if (!waitingConnector) {
      for (const reference of view.connector_references) {
        const record = connectorRows.find(
          (row) => row.id === reference.connector_id || row.slug === reference.slug,
        );
        if (record && (record.needs_reauth || record.health_state === "needs_reauth")) {
          waitingConnector = { id: record.id, name: record.name, state: "expired" };
          break;
        }
      }
    }
    const strip = workflowStrip({
      automation,
      failed: false,
      disabled: view.lifecycle === "archived",
      noSteps: view.steps.length === 0,
      health: view.health_state,
      failedRunId: null,
      repairPrepared: preparedRepairs.has(view.id),
      waitingConnector,
      rights: { write: false, chat: false },
    });
    result.set(view.id, {
      operating_status: workflowOperatingStatus(strip.kind),
      authority_environments: summarizeAuthorityEnvironments(authorities),
    });
  }
  return result;
}
