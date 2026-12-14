import type { Executor } from "../db/client.ts";
import { connectorGapGuidance } from "./connector-gap.ts";
import type { WorkflowEffectManifest } from "./effect-manifest.ts";
import { previewWorkflowAuthority } from "./execution-authorities.ts";
import { resolveWorkflowReviewEnvironment } from "./execution-environment.ts";
import { diagnoseWorkflow } from "./gate-diagnosis.ts";
import { repairGuidanceForIssues } from "./issue-remedies.ts";
import { loadVersionDefinition } from "./persistence/version-definition.ts";
import { inspectHeldPreviewEvidence } from "./report-delivery-proposal.ts";
import { declaredScheduleInputGaps, type ScheduleInputGap } from "./schedule-input-readiness.ts";

export interface EnvironmentReview {
  workflow_version_id: string | null | undefined;
  is_draft?: boolean;
  eligible_for_repeated_runs?: boolean;
  issues?: WorkflowEffectManifest["issues"];
  unavailable_steps?: string[];
  verification_unavailable?: boolean;
  repair_guidance?: Array<
    | ReturnType<typeof repairGuidanceForIssues>[number]
    | {
        step_id: ScheduleInputGap["step_id"];
        code: ScheduleInputGap["code"];
        instruction: string;
        remedy_kind: "patch";
      }
  >;
  diagnoses?: Array<{ step_id: string; code: string; remedy_kind: string }>;
  preview_evidence?: Awaited<ReturnType<typeof inspectHeldPreviewEvidence>>;
  schedule_input_gaps?: ScheduleInputGap[];
}

async function scheduleInputGapsOf(
  db: Executor,
  tenant_id: string,
  version_id: string,
): Promise<ScheduleInputGap[]> {
  const definition = await loadVersionDefinition(db, tenant_id, version_id);
  return definition ? declaredScheduleInputGaps(definition) : [];
}

export async function reviewAutomationEnvironment(
  db: Executor,
  tenant_id: string,
  workflow_id: string,
  version_id: string | null | undefined,
  environment: "dev" | "prod",
  { is_draft }: { is_draft: boolean },
): Promise<EnvironmentReview> {
  try {
    const input = version_id
      ? {
          tenant_id,
          workflow_id,
          workflow_version_id: version_id,
          execution_environment: environment,
        }
      : null;
    const preview = input ? await previewWorkflowAuthority(input, db) : null;
    const held = input ? await inspectHeldPreviewEvidence(input, db) : null;
    const diagnosis =
      version_id && preview
        ? await diagnoseWorkflow(db, tenant_id, workflow_id, environment, {
            version_id,
            preview,
            held,
          })
        : null;
    const scheduleGaps = version_id ? await scheduleInputGapsOf(db, tenant_id, version_id) : [];
    return {
      workflow_version_id: version_id,
      is_draft,
      ...(scheduleGaps.length > 0 ? { schedule_input_gaps: scheduleGaps } : {}),
      eligible_for_repeated_runs: preview?.eligible_for_repeated_runs ?? false,
      issues: preview?.manifest.issues ?? [],
      unavailable_steps: preview?.unavailable_steps ?? [],
      diagnoses: (diagnosis?.diagnoses ?? []).map((entry) => ({
        step_id: entry.subject.step_id,
        code: entry.code,
        remedy_kind: entry.remedy_kind,
      })),
      preview_evidence: held,
      repair_guidance: [
        ...repairGuidanceForIssues(
          preview?.manifest.issues ?? [],
          preview?.manifest.effects ?? [],
          preview?.storage_refusals ?? [],
          preview?.request_refusals ?? [],
          diagnosis,
        ),
        ...connectorGapGuidance(diagnosis?.diagnoses ?? []).map((entry) => ({
          ...entry,
          remedy_kind: "reconnect" as const,
        })),
        ...scheduleGaps.map(({ step_id, code, instruction }) => ({
          step_id,
          code,
          instruction,
          remedy_kind: "patch" as const,
        })),
      ],
    };
  } catch {
    return { workflow_version_id: version_id, verification_unavailable: true };
  }
}

export function blockingIssues(
  review: Pick<
    EnvironmentReview,
    "issues" | "diagnoses" | "eligible_for_repeated_runs" | "schedule_input_gaps"
  >,
): Array<{ step_id: string; code: string }> {
  const fromGate = review.eligible_for_repeated_runs ? [] : (review.diagnoses ?? []);
  const source = fromGate.length > 0 ? fromGate : (review.issues ?? []);
  return [
    ...source.map(({ step_id, code }) => ({ step_id, code })),
    ...(review.schedule_input_gaps ?? []).map(({ step_id, code }) => ({ step_id, code })),
  ];
}

export function blockingGuidance<G extends { step_id: string; code: string }>(
  review: Pick<EnvironmentReview, "diagnoses" | "eligible_for_repeated_runs"> & {
    repair_guidance?: readonly G[];
  },
): Array<Omit<G, "code"> & { code: string }> {
  const gate = review.eligible_for_repeated_runs ? [] : (review.diagnoses ?? []);
  return (review.repair_guidance ?? []).map((entry) => {
    const own = gate.filter((diagnosis) => diagnosis.step_id === entry.step_id);
    const label =
      own.some((diagnosis) => diagnosis.code === entry.code) || own.length !== 1
        ? entry.code
        : (own[0]?.code ?? entry.code);
    return { ...entry, code: label };
  });
}

export function modelFacingReview(review: EnvironmentReview) {
  return {
    ...review,
    issues: blockingIssues(review),
    repair_guidance: blockingGuidance(review),
  };
}

type AutomationReadinessState = "eligible" | "repair_required" | "verification_unavailable";

export interface AutomationReadiness {
  environment: "dev" | "prod";
  workflow_version_id: string | null;
  state: AutomationReadinessState;
  issues: Array<{ step_id: string; code: string }>;
  repair_guidance: Array<{ step_id: string; code: string; instruction: string }>;
}

export async function inspectAutomationReadiness(
  db: Executor,
  tenant_id: string,
  workflow: { id: string; current_version_id?: string | null; draft_version_id?: string | null },
  environment?: "dev" | "prod",
): Promise<AutomationReadiness> {
  const version_id = workflow.draft_version_id ?? workflow.current_version_id ?? null;
  const resolved =
    environment ??
    (
      await resolveWorkflowReviewEnvironment(db, tenant_id, workflow.id, { version_id }).catch(
        () => ({ environment: "prod" as const }),
      )
    ).environment;
  const review = await reviewAutomationEnvironment(
    db,
    tenant_id,
    workflow.id,
    version_id,
    resolved,
    { is_draft: Boolean(workflow.draft_version_id) },
  );
  const state: AutomationReadinessState = review.verification_unavailable
    ? "verification_unavailable"
    : review.eligible_for_repeated_runs && (review.schedule_input_gaps ?? []).length === 0
      ? "eligible"
      : "repair_required";
  return {
    environment: resolved,
    workflow_version_id: version_id,
    state,
    issues: blockingIssues(review),
    repair_guidance: blockingGuidance(review).map(({ step_id, code, instruction }) => ({
      step_id,
      code,
      instruction,
    })),
  };
}
