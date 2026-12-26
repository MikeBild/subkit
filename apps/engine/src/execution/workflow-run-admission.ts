import { z } from "@hono/zod-openapi";
import { and, eq } from "drizzle-orm";
import { getConnectorForEnvironment } from "../connectors/index.ts";
import { lockCatalogVocabulary } from "../db/catalog-vocabulary.ts";
import type { Db } from "../db/client.ts";
import { workflows } from "../db/schema/index.ts";
import { readExternalPolicy, workflowRequestApproval } from "../identity/index.ts";
import { RequestSourceSchema } from "../observability/service-metadata.ts";
import { modelCallLabel, previewWorkflowAuthority } from "../workflows/index.ts";
import { normalizeWorkflowRunInput } from "../workflows/run-input.ts";
import { JsonValueSchema } from "../workflows/types.ts";
import { inputSchemaVerdict, lockIdempotentExecution } from "./admission-facts.ts";
import { admitAuthorizedWorkflowExecution } from "./authority-admission.ts";
import { authorizationContextFromPrincipal } from "./authorization-context.ts";
import { bindCallerBudget, reserveCallerBudget } from "./caller-budget.ts";
import { assertExecutionPrivacySupported, callerFromPrincipal } from "./caller-context.ts";
import { type AdmissionDecision, boundaryOfExecution, decideAdmission } from "./core/admission.ts";
import { resolveDefinition } from "./resolve-definition.ts";
import { readRunCoverage } from "./run-coverage.ts";
import { recoverExecutionPayload } from "./sensitive-payload.ts";
import { createExecution } from "./state.ts";
import { requestApprovalOperation } from "./steps/request/side-effects.ts";
import { workflowApprovalDecision } from "./workflow-approval-decision.ts";

const schema = z
  .object({
    tenant_id: z.string().uuid(),
    workflow_id: z.string().uuid(),
    workflow_version_id: z.string().uuid().optional(),
    expected_workflow_version_id: z.string().uuid().optional(),
    execution_authority_id: z.string().uuid().optional(),
    execution_environment: z.enum(["dev", "prod"]),
    request_source: RequestSourceSchema,
    input: JsonValueSchema.optional(),
    idempotency_key: z.string().min(1).max(512).optional(),
    parent_execution_id: z.string().uuid().nullable().optional(),
    hold_writes: z.boolean().optional(),
  })
  .strict();

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}

function enforce(decision: AdmissionDecision): AdmissionDecision {
  if (decision.kind === "rejected") fail(decision.code, decision.message);
  return decision;
}

async function heldModelSteps(
  db: Db,
  input: z.infer<typeof schema>,
  resolved: { workflow_version_id: string; def: { steps: ReadonlyArray<{ kind: string }> } },
): Promise<{ model_step_ids: string[]; unresolved_call_ids: string[] }> {
  if (
    !resolved.def.steps.some(
      (step) => step.kind === "model" || step.kind === "web_search" || step.kind === "call",
    )
  )
    return { model_step_ids: [], unresolved_call_ids: [] };
  const preview = await previewWorkflowAuthority(
    {
      tenant_id: input.tenant_id,
      workflow_id: input.workflow_id,
      workflow_version_id: resolved.workflow_version_id,
      execution_environment: input.execution_environment,
    },
    db,
  );
  return {
    model_step_ids: (preview.manifest.model_calls ?? []).map(modelCallLabel),
    unresolved_call_ids: preview.call_refusals.flatMap((refusal) =>
      refusal.reason === "child_unavailable" ? [] : [refusal.step_id],
    ),
  };
}

async function writesConfirmed(
  db: Db,
  input: z.infer<typeof schema>,
  workflow_version_id: string,
): Promise<boolean> {
  const subject = {
    tenant_id: input.tenant_id,
    workflow_id: input.workflow_id,
    workflow_version_id,
    execution_environment: input.execution_environment,
  };
  if ((await readRunCoverage(db, subject)).covered) return true;
  return (await workflowApprovalDecision(db, subject)).reason === "rule";
}

export async function admitWorkflowRun(
  raw: unknown,
  db: Db,
  principal?: import("../auth/types.ts").ResolvedPrincipal | null,
  workflowPermission?: import("./workflow-permission.ts").WorkflowPermission | null,
) {
  const input = schema.parse(raw);
  enforce(decideAdmission(input, { stage: "requested_version" }));
  const [saved] = await db
    .select({ lifecycle: workflows.lifecycle })
    .from(workflows)
    .where(and(eq(workflows.tenant_id, input.tenant_id), eq(workflows.id, input.workflow_id)))
    .limit(1);
  enforce(decideAdmission(input, { stage: "lifecycle", lifecycle: saved?.lifecycle ?? null }));
  const resolved = await resolveDefinition(db, input.tenant_id, {
    kind: "saved",
    workflow_id: input.workflow_id,
    ...(input.workflow_version_id ? { version_id: input.workflow_version_id } : {}),
  });
  const normalized = JsonValueSchema.parse(
    normalizeWorkflowRunInput(input.input, resolved.def.input_schema) ?? null,
  );
  const caller = callerFromPrincipal(
    principal,
    input.tenant_id,
    resolved.def.product_id,
    resolved.def.required_caller_kind,
  );
  assertExecutionPrivacySupported(input.request_source, resolved.def.execution_privacy, principal);
  enforce(decideAdmission(input, { stage: "binding" }));
  if (input.hold_writes !== true && (await readExternalPolicy(db, input.tenant_id)).rules.length) {
    let confirmed: Promise<boolean> | null = null;
    for (const step of resolved.def.steps) {
      if (step.kind !== "request") continue;
      const mcp = step.protocol === "mcp" ? step.mcp : undefined;
      const approval = await workflowRequestApproval(
        db,
        input.tenant_id,
        {
          ...requestApprovalOperation(step),
          workflow_id: input.workflow_id,
          connector_id: step.connector_id
            ? ((
                await getConnectorForEnvironment(
                  input.tenant_id,
                  step.connector_id,
                  input.execution_environment,
                  db,
                )
              )?.id ?? step.connector_id)
            : null,
          method: step.method ?? "GET",
          path: step.path ?? step.url ?? "/",
          ...(mcp
            ? {
                mcp_tool:
                  mcp.tool ??
                  (mcp.operation === "read_resource" ? "resources/read" : "prompts/get"),
              }
            : {}),
        },
        principal,
      );
      if (approval === "ask_first") {
        confirmed ??= writesConfirmed(db, input, resolved.workflow_version_id);
        if (await confirmed) continue;
      }
      if (approval) {
        if (input.execution_authority_id || input.hold_writes === false)
          fail(
            "workspace_approval_required",
            "This external request requires a one-time approval.",
          );
        input.hold_writes = true;
        break;
      }
    }
  }
  if (input.hold_writes !== true) {
    const {
      hold_writes: _hold,
      expected_workflow_version_id: _expectedWorkflowVersionId,
      ...authorityInput
    } = input;
    try {
      const admitted = await admitAuthorizedWorkflowExecution(
        authorityInput,
        db,
        caller,
        authorizationContextFromPrincipal(principal, workflowPermission, input.workflow_id),
      );
      return { ...admitted, hold_writes: false };
    } catch (error) {
      const fallback = decideAdmission(input, {
        stage: "authority_refusal",
        code: (error as { code?: string }).code ?? null,
        message: (error as Error).message,
      });
      if (fallback.kind !== "downgrade") throw error;
    }
  }
  enforce(
    decideAdmission(input, {
      stage: "held_model_steps",
      ...(await heldModelSteps(db, input, resolved)),
    }),
  );
  enforce(
    decideAdmission(input, {
      stage: "input",
      verdict: inputSchemaVerdict(normalized, resolved.def.input_schema),
    }),
  );
  return db.transaction(async (tx) => {
    await lockCatalogVocabulary(tx, input.tenant_id);
    if (input.idempotency_key) {
      const existing = await lockIdempotentExecution(tx, input.tenant_id, input.idempotency_key);
      if (existing) {
        enforce(
          decideAdmission(input, {
            stage: "replay",
            existing: boundaryOfExecution(
              existing,
              recoverExecutionPayload(existing.input, input.tenant_id, existing.id),
            ),
            requested: {
              binding: "held",
              execution_authority_id: null,
              workflow_id: input.workflow_id,
              workflow_version_id: resolved.workflow_version_id,
              execution_mode: input.execution_environment,
              parent_execution_id: input.parent_execution_id ?? null,
              caller_context: caller,
              caller_origin: caller ? "principal" : "unknown",
              input: normalized,
            },
          }),
        );
        return {
          execution_id: existing.id,
          execution_authority_id: null,
          workflow_version_id: resolved.workflow_version_id,
          input: normalized,
          status: existing.status,
          replayed: true,
          hold_writes: true,
        };
      }
    }
    const reservation = await reserveCallerBudget(tx, resolved.def, caller, normalized);
    const execution_id = await createExecution(tx, {
      tenant_id: input.tenant_id,
      workflow_id: input.workflow_id,
      workflow_version_id: resolved.workflow_version_id,
      source_kind: "saved",
      source_ref: input.parent_execution_id ? { rerun_of: input.parent_execution_id } : null,
      request_source: input.request_source,
      execution_mode: input.execution_environment,
      input: normalized,
      idempotency_key: input.idempotency_key ?? null,
      parent_execution_id: input.parent_execution_id ?? null,
      hold_writes: true,
      caller_context: caller,
      caller_origin: caller ? "principal" : "unknown",
      authorization_context: authorizationContextFromPrincipal(
        principal,
        workflowPermission,
        input.workflow_id,
      ),
      execution_privacy: resolved.def.execution_privacy,
    });
    await bindCallerBudget(tx, input.tenant_id, execution_id, reservation);
    return {
      execution_id,
      execution_authority_id: null,
      workflow_version_id: resolved.workflow_version_id,
      input: normalized,
      status: "queued" as const,
      replayed: false,
      hold_writes: true,
    };
  });
}
