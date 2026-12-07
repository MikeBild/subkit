import type { ResolvedPrincipal } from "../auth/index.ts";
import { getConnectorForEnvironment } from "../connectors/index.ts";
import type { Executor } from "../db/index.ts";
import {
  type BoundaryEffect,
  type ConfirmedBoundary,
  chosenAskBeforeWriting,
  type DeclaredEffect,
  describeExternalCall,
  type HumanApprovalDecision,
  readExternalPolicy,
  requiresHumanApproval,
} from "../identity/index.ts";
import { resolveDefinition } from "./resolve-definition.ts";
import { requestApprovalOperation } from "./steps/request/side-effects.ts";

const EFFECT_FREE_KINDS = new Set(["transform", "model", "wait"]);

export async function workflowApprovalDecision(
  db: Executor,
  input: {
    readonly tenant_id: string;
    readonly workflow_id: string;
    readonly workflow_version_id?: string | undefined;
    readonly execution_environment: "dev" | "prod";
    readonly principal: ResolvedPrincipal | null;
  },
): Promise<HumanApprovalDecision> {
  return approvalDecisionFor(db, {
    ...input,
    source: {
      kind: "saved",
      workflow_id: input.workflow_id,
      ...(input.workflow_version_id ? { version_id: input.workflow_version_id } : {}),
    },
  });
}

export async function draftApprovalDecision(
  db: Executor,
  input: {
    readonly tenant_id: string;
    readonly workflow_id: string | null;
    readonly definition: unknown;
    readonly execution_environment: "dev" | "prod";
    readonly principal: ResolvedPrincipal | null;
    readonly boundary?: {
      readonly effects: readonly BoundaryEffect[];
      readonly confirmed: readonly ConfirmedBoundary[];
    };
  },
): Promise<HumanApprovalDecision> {
  return approvalDecisionFor(db, {
    ...input,
    source: { kind: "draft", definition: input.definition },
  });
}

async function approvalDecisionFor(
  db: Executor,
  input: {
    readonly tenant_id: string;
    readonly workflow_id: string | null;
    readonly source: Parameters<typeof resolveDefinition>[2];
    readonly execution_environment: "dev" | "prod";
    readonly principal: ResolvedPrincipal | null;
    readonly boundary?: {
      readonly effects: readonly BoundaryEffect[];
      readonly confirmed: readonly ConfirmedBoundary[];
    };
  },
): Promise<HumanApprovalDecision> {
  const policy = await readExternalPolicy(db, input.tenant_id);
  const resolved = await resolveDefinition(db, input.tenant_id, input.source);
  const effects: (DeclaredEffect | null)[] = [];
  for (const step of resolved.def.steps) {
    if (EFFECT_FREE_KINDS.has(step.kind)) continue;
    if (step.kind !== "request") {
      effects.push(null);
      continue;
    }
    const declared = requestApprovalOperation(step);
    const connector = step.connector_id
      ? await getConnectorForEnvironment(
          input.tenant_id,
          step.connector_id,
          input.execution_environment,
          db,
        )
      : null;
    if (step.connector_id && !connector) {
      effects.push(null);
      continue;
    }
    const mcp = step.protocol === "mcp" ? step.mcp : undefined;
    const described = await describeExternalCall(
      db,
      input.tenant_id,
      {
        ...declared,
        source: "workflow",
        workflow_id: input.workflow_id,
        connector_id: connector?.id ?? null,
        method: step.method ?? "GET",
        path: step.path ?? step.url ?? "/",
        ...(mcp
          ? {
              mcp_tool:
                mcp.tool ?? (mcp.operation === "read_resource" ? "resources/read" : "prompts/get"),
            }
          : {}),
      },
      policy,
    );
    if (!described) {
      if (declared.write) effects.push(null);
      continue;
    }
    effects.push({ ...described.effect, write: described.effect.write || declared.write });
  }
  const personal =
    input.principal?.kind === "user"
      ? await chosenAskBeforeWriting(db, {
          tenant_id: input.tenant_id,
          user_id: input.principal.id,
        })
      : null;
  return requiresHumanApproval({
    effects,
    policy,
    personal_ask_first: personal === true,
    ...(input.boundary ? { boundary: input.boundary } : {}),
  });
}
