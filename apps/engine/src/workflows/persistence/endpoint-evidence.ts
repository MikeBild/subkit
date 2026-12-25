import { and, eq, inArray } from "drizzle-orm";
import { type Executor, executionSteps, executions } from "../../db/index.ts";
import type { DomainRequestStep } from "../domain-types.ts";
import type { WorkflowView } from "../view.ts";

export interface EndpointEvidence {
  version_id: string;
  step_id: string;
  connector_id: string;
  method: string;
  path: string;
  body_shape: unknown;
  response_projection: string;
}

function bodyShape(value: unknown, depth = 0): unknown {
  if (depth >= 6) return "unknown";
  if (value === null) return "null";
  if (Array.isArray(value)) return value.length ? [bodyShape(value[0], depth + 1)] : [];
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 40)
        .map(([key, child]) => [key, bodyShape(child, depth + 1)]),
    );
  }
  return typeof value;
}

function endpointPath(step: DomainRequestStep): string | null {
  if (step.path?.startsWith("/") && !step.path.includes("?")) return step.path;
  if (!step.url) return null;
  try {
    return new URL(step.url).pathname;
  } catch {
    return null;
  }
}

export async function loadEndpointEvidence(
  tenantId: string,
  candidates: WorkflowView[],
  db: Executor,
): Promise<Map<string, EndpointEvidence[]>> {
  const versions = candidates.flatMap((view) =>
    view.current_version_id ? [view.current_version_id] : [],
  );
  const result = new Map<string, EndpointEvidence[]>();
  if (!versions.length) return result;
  const rows = await db
    .selectDistinct({
      workflow_id: executions.workflow_id,
      version_id: executions.workflow_version_id,
      step_key: executionSteps.step_key,
    })
    .from(executions)
    .innerJoin(executionSteps, eq(executionSteps.execution_id, executions.id))
    .where(
      and(
        eq(executions.tenant_id, tenantId),
        eq(executionSteps.tenant_id, tenantId),
        inArray(executions.workflow_version_id, versions),
        eq(executions.status, "succeeded"),
        eq(executions.source_kind, "saved"),
        eq(executions.hold_writes, false),
        eq(executionSteps.status, "succeeded"),
        eq(executionSteps.held, false),
      ),
    );
  for (const view of candidates) {
    if (!view.current_version_id) continue;
    const succeeded = new Set(
      rows
        .filter((row) => row.workflow_id === view.id && row.version_id === view.current_version_id)
        .map((row) => row.step_key),
    );
    const evidence: EndpointEvidence[] = [];
    for (const step of view.definition.steps) {
      if (step.kind !== "request" || !step.connector_id || !step.method || !succeeded.has(step.id))
        continue;
      const path = endpointPath(step);
      if (!path) continue;
      evidence.push({
        version_id: view.current_version_id,
        step_id: step.id,
        connector_id: step.connector_id,
        method: step.method,
        path,
        body_shape: bodyShape(step.body),
        response_projection: step.data_selector ?? "$",
      });
    }
    if (evidence.length) result.set(view.id, evidence);
  }
  return result;
}
