import { type LocalConfirmation, localConfirmationOf } from "@shared/device/confirmation.ts";
import {
  HANDOVER_CARD_KIND,
  type HandoverCard,
  handoverCardOf,
} from "@shared/device/handover-card.ts";
import { refreshDraftSummary, WORKFLOW_BINDING_TOOL } from "./authoring-state/index.ts";
import type { ResumeFormField } from "./resume-form.ts";
import { resumeFormFields } from "./resume-form.ts";
import { approvalHandleFromElicitationInput } from "./tools/ask-user/commit-intent.ts";
import type { ConversationRecord, DraftDocument, WorkflowDraftPreviewSummary } from "./types.ts";

type ConnectorProbe = NonNullable<NonNullable<DraftDocument["connector"]>["latest_probe"]>;

export interface ResumeSummary {
  active_target: {
    kind: "connector" | "workflow" | "none";
    name: string | null;
    slug: string | null;
    id: string | null;
    environment: string | null;
  };
  stage: string;
  focused_run: {
    execution_id: string;
    status: string;
    recorded_at: string;
  } | null;
  live_test: {
    execution_id: string;
    status: string;
    held: boolean;
  } | null;
  last_successful_probe: string | null;
  last_successful_preview: string | null;
  unsaved: boolean;
  pending_approval: {
    id: string;
    tool_call_id?: string | null;
    tool_name: string;
    prompt?: {
      question: string;
      intent_kind?: string;
      approval_backed?: boolean;
      authorization_url?: string;
      fields?: ResumeFormField[];
      external_tool?: ExternalToolSubject;
      effect?: ConnectorCallSubject;
      subjects?: string[];
      kind?: string;
      diffs?: ConfirmDiff[];
      device?: LocalConfirmation;
      ask_reason?: string;
      ask_detail?: string;
      payment_id?: string;
    };
    summary: string;
    expires_at: string;
  } | null;
  next_action: string;
  one_sentence: string;
}

export interface BuildResumeSummaryParams {
  conversation: ConversationRecord;
  draft: DraftDocument | null | undefined;
  pendingElicitation?: {
    id: string;
    tool_call_id?: string | null;
    tool_name: string;
    input?: unknown;
    summary?: string | null;
    expires_at: string;
  } | null;
  liveTestExecution?: { execution_id: string; status: string; held: boolean } | null;
  finalRunUnconfirmed?: boolean;
}

export function shouldShowResumeSummary(params: BuildResumeSummaryParams): boolean {
  const { conversation, draft } = params;
  if (conversation.status === "committed" || conversation.status === "abandoned") return false;
  if (params.pendingElicitation) return true;
  if (!draft) return false;
  const hasConnectorDraft = draft.connector !== undefined && draft.connector !== null;
  const hasWorkflowSteps = draft.workflow.steps.length > 0;
  const hasPreview = draft.latest_preview !== null && draft.latest_preview !== undefined;
  const hasProbe =
    draft.connector?.latest_probe !== null && draft.connector?.latest_probe !== undefined;
  return hasConnectorDraft || hasWorkflowSteps || hasPreview || hasProbe;
}

export function buildResumeSummary(params: BuildResumeSummaryParams): ResumeSummary {
  const { conversation, draft } = params;
  const d: Partial<DraftDocument> = draft ? refreshDraftSummary(draft) : {};
  const workflowPersisted =
    d.summary?.checkpoints.some(
      (checkpoint) =>
        checkpoint.key === "workflow_persisted" &&
        checkpoint.status === "fresh" &&
        checkpoint.ok === true,
    ) ?? false;
  const openedOnly =
    d.state?.checkpoints.workflow_persisted?.verified_by_tool === WORKFLOW_BINDING_TOOL;
  const workflowSaved = workflowPersisted && !openedOnly && params.finalRunUnconfirmed !== true;
  const workflowOpen = workflowPersisted && openedOnly;
  const workflowSaveConflict =
    d.state?.latest_workflow_save_error?.code === "draft_conflict" &&
    d.state.latest_workflow_save_error.mutation_seq === d.state.workflow_mutation_seq;
  const latestRun = d.state?.latest_execution ?? null;
  const focusedRun =
    workflowOpen &&
    latestRun &&
    (!conversation.target_workflow_id || latestRun.workflow_id === conversation.target_workflow_id)
      ? {
          execution_id: latestRun.execution_id,
          status: latestRun.status,
          recorded_at: latestRun.recorded_at,
        }
      : null;
  const liveTest = params.liveTestExecution ?? null;
  const connector = d.connector ?? null;
  const connectorSaved = typeof connector?.saved_connector_id === "string";
  const workflow = d.workflow;
  const workflowSteps = workflow?.steps.length ?? 0;
  const hasWorkflow = workflowSteps > 0;

  let activeKind: "connector" | "workflow" | "none" = "none";
  let targetName: string | null = null;
  let targetSlug: string | null = null;
  let targetId: string | null = null;
  let environment: string | null = null;

  if (connector && !connectorSaved) {
    activeKind = "connector";
    targetName = connector.name ?? null;
    targetSlug = connector.slug ?? null;
    environment = connector.environment ?? null;
  } else if (hasWorkflow) {
    activeKind = "workflow";
    targetName = workflow?.name ?? null;
    targetSlug = workflow?.slug ?? null;
    targetId = conversation.target_workflow_id ?? null;
  } else if (connectorSaved) {
    activeKind = "connector";
    targetName = connector?.name ?? null;
    targetSlug = connector?.slug ?? null;
    targetId = conversation.target_connector_id ?? null;
    environment = connector?.environment ?? null;
  }

  const probe = connector?.latest_probe ?? null;
  const lastProbe =
    probe && probe.ok === true
      ? `${probe.method ?? "GET"} ${probe.path ?? "/"} → ${probe.status_code ?? "ok"}`
      : null;
  const previewCheckpoint = d.summary?.checkpoints.find(
    (checkpoint) => checkpoint.key === "workflow_previewed",
  );
  const preview = previewCheckpoint?.status === "stale" ? null : (d.latest_preview ?? null);
  const lastPreview = preview && preview.ok === true ? preview.summary : null;

  const pendingElicitation = params.pendingElicitation ?? null;
  const pendingApproval = pendingElicitation
    ? {
        id: pendingElicitation.id,
        ...(pendingElicitation.tool_call_id !== undefined
          ? { tool_call_id: pendingElicitation.tool_call_id }
          : {}),
        tool_name: pendingElicitation.tool_name,
        summary: pendingElicitation.summary ?? "",
        ...pendingPrompt(pendingElicitation.input, pendingElicitation.tool_name),
        expires_at: pendingElicitation.expires_at,
      }
    : null;

  const nextAction = computeNextAction({
    activeKind,
    connector,
    connectorSaved,
    hasWorkflow,
    workflowSaved,
    workflowOpen,
    workflowSaveConflict,
    focusedRun: focusedRun !== null,
    probe,
    preview,
    pendingApproval,
  });

  const stage = computeStage({
    activeKind,
    connectorSaved,
    hasWorkflow,
    workflowSaved,
    workflowOpen,
    workflowSaveConflict,
    focusedRun: focusedRun !== null,
    probe,
    preview,
    pendingApproval,
  });

  const oneSentence = buildOneSentence({
    activeKind,
    targetName,
    environment,
    stage,
    pendingApproval,
    nextAction,
  });

  return {
    active_target: {
      kind: activeKind,
      name: targetName,
      slug: targetSlug,
      id: targetId,
      environment,
    },
    stage,
    focused_run: focusedRun,
    live_test: liveTest,
    last_successful_probe: lastProbe,
    last_successful_preview: lastPreview,
    unsaved:
      activeKind === "connector"
        ? !connectorSaved
        : hasWorkflow && (workflowSaveConflict || (!workflowSaved && !workflowOpen)),
    pending_approval: pendingApproval,
    next_action: nextAction,
    one_sentence: oneSentence,
  };
}

interface NextActionInputs {
  activeKind: "connector" | "workflow" | "none";
  connector: NonNullable<DraftDocument["connector"]> | null;
  connectorSaved: boolean;
  hasWorkflow: boolean;
  workflowSaved: boolean;
  workflowOpen: boolean;
  workflowSaveConflict: boolean;
  focusedRun: boolean;
  probe: ConnectorProbe | null;
  preview: WorkflowDraftPreviewSummary | null;
  pendingApproval: ResumeSummary["pending_approval"];
}

function computeNextAction(p: NextActionInputs): string {
  if (p.pendingApproval) {
    return "Resolve the pending approval to continue (approve or reject).";
  }
  if (p.activeKind === "connector" && !p.connectorSaved) {
    if (p.probe?.ok !== true) {
      return "Probe the connector draft before saving so auth and response shape are verified.";
    }
    return "Save the connector draft now that the probe succeeded.";
  }
  if (p.activeKind === "workflow" || (p.connectorSaved && p.hasWorkflow)) {
    if (p.workflowSaveConflict) {
      return "The saved draft changed elsewhere. Your local changes are still here; inspect the saved draft and reconcile the difference before saving again.";
    }
    if (p.workflowSaved)
      return "Workflow saved. Review activation and automatic-run permission in the workflow.";
    if (p.focusedRun) return "Ask what went wrong in this run, or how to repair it.";
    if (p.workflowOpen) return "Describe what to change in this workflow.";
    if (p.preview?.ok !== true) {
      return "Preview a step or the whole workflow before committing.";
    }
    return "Commit the workflow — the last preview succeeded.";
  }
  if (p.connectorSaved && !p.hasWorkflow) {
    return "Describe the workflow you want to build with this saved connector.";
  }
  return "Continue the conversation.";
}

function computeStage(
  p: Pick<
    NextActionInputs,
    | "activeKind"
    | "connectorSaved"
    | "hasWorkflow"
    | "workflowSaved"
    | "workflowOpen"
    | "workflowSaveConflict"
    | "focusedRun"
    | "probe"
    | "preview"
    | "pendingApproval"
  >,
): string {
  if (p.pendingApproval) return "awaiting_approval";
  if (p.activeKind === "connector" && !p.connectorSaved) {
    if (p.probe?.ok === true) return "connector_ready_to_save";
    return "connector_drafting";
  }
  if (p.activeKind === "workflow" || (p.connectorSaved && p.hasWorkflow)) {
    if (p.workflowSaveConflict) return "workflow_draft_conflict";
    if (p.workflowSaved) return "workflow_saved";
    if (p.focusedRun) return "run_focus";
    if (p.workflowOpen) return "workflow_open";
    if (p.preview?.ok === true) return "workflow_ready_to_commit";
    return "workflow_drafting";
  }
  if (p.connectorSaved) return "connector_saved";
  return "onboarding";
}

interface OneSentenceInputs {
  activeKind: "connector" | "workflow" | "none";
  targetName: string | null;
  environment: string | null;
  stage: string;
  pendingApproval: ResumeSummary["pending_approval"];
  nextAction: string;
}

function buildOneSentence(p: OneSentenceInputs): string {
  const target =
    p.activeKind === "connector"
      ? `connector${p.targetName ? ` "${p.targetName}"` : ""}`
      : p.activeKind === "workflow"
        ? `workflow${p.targetName ? ` "${p.targetName}"` : ""}`
        : "this conversation";
  const env = p.environment ? ` in ${p.environment}` : "";
  if (p.pendingApproval) {
    return `You were setting up ${target}${env} and left an approval pending. ${p.nextAction}`;
  }
  switch (p.stage) {
    case "connector_ready_to_save":
      return `You were setting up ${target}${env}; the probe succeeded. ${p.nextAction}`;
    case "connector_drafting":
      return `You were drafting ${target}${env} but have not probed it yet. ${p.nextAction}`;
    case "workflow_saved":
      return `You saved ${target}. ${p.nextAction}`;
    case "workflow_draft_conflict":
      return `The saved draft changed while you were editing ${target}. Your local changes remain. ${p.nextAction}`;
    case "run_focus":
      return `You are looking into a run of ${target}. ${p.nextAction}`;
    case "workflow_open":
      return `You are working on ${target}. ${p.nextAction}`;
    case "workflow_ready_to_commit":
      return `You were authoring ${target}; the last preview succeeded. ${p.nextAction}`;
    case "workflow_drafting":
      return `You were authoring ${target} but have not previewed it yet. ${p.nextAction}`;
    case "connector_saved":
      return `You saved a connector but have not started a workflow yet. ${p.nextAction}`;
    default:
      return `You have an in-progress conversation. ${p.nextAction}`;
  }
}

export interface ExternalToolSubject {
  connector: string;
  tool: string;
  server_claim?: string;
}

export interface ConnectorCallSubject {
  connector: string;
  method: string;
  target: string | null;
}

function connectorCallSubject(value: unknown): ConnectorCallSubject | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { connector, method, target } = value as Record<string, unknown>;
  if (typeof connector !== "string" || !connector.trim()) return undefined;
  if (typeof method !== "string" || !method.trim()) return undefined;
  return { connector, method, target: typeof target === "string" && target ? target : null };
}

function externalToolSubject(value: unknown): ExternalToolSubject | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { connector, tool, server_claim } = value as Record<string, unknown>;
  if (typeof connector !== "string" || !connector.trim()) return undefined;
  if (typeof tool !== "string" || !tool.trim()) return undefined;
  return {
    connector,
    tool,
    ...(typeof server_claim === "string" && server_claim.trim() ? { server_claim } : {}),
  };
}

const PENDING_SUBJECTS_MAX = 100;

function clip(text: string, max: number): string {
  return text.trim().slice(0, max);
}

function subjectLabel(subject: unknown): string | null {
  if (!subject || typeof subject !== "object" || Array.isArray(subject)) return null;
  const { id, title, status } = subject as Record<string, unknown>;
  if (typeof title === "string" && title.trim()) return clip(title, 200);
  if (typeof id !== "string" || !id.trim()) return null;
  return status === "not_found" ? `${clip(id, 64)} (not found)` : clip(id, 64);
}

function targetLabel(target: unknown): string | null {
  if (!target || typeof target !== "object" || Array.isArray(target)) return null;
  const { kind } = target as Record<string, unknown>;
  return kind === "skill_draft" ? "Target: new draft skill (needs activation)" : null;
}

function pendingSubjects(value: unknown): string[] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const pending = value as Record<string, unknown>;
  if (!Array.isArray(pending.subjects)) return undefined;
  const subjects = pending.subjects
    .slice(0, PENDING_SUBJECTS_MAX)
    .map(subjectLabel)
    .filter((label): label is string => label !== null);
  if (subjects.length === 0) return undefined;
  const target = targetLabel(pending.target);
  const excerpt =
    typeof pending.body_excerpt === "string" && pending.body_excerpt.trim()
      ? clip(pending.body_excerpt, 300)
      : null;
  return [...subjects, ...(target ? [target] : []), ...(excerpt ? [excerpt] : [])];
}

function pendingTransferBytes(value: unknown): number | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const transfer = (value as Record<string, unknown>).execution_data_transfer;
  if (!transfer || typeof transfer !== "object" || Array.isArray(transfer)) return undefined;
  const size = (transfer as Record<string, unknown>).size_bytes;
  return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : undefined;
}

interface ConfirmDiff {
  label: string;
  preview?: string;
}

function confirmDiffs(value: unknown): ConfirmDiff[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const diffs = value.flatMap((entry): ConfirmDiff[] => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const { label, preview } = entry as Record<string, unknown>;
    if (typeof label !== "string") return [];
    return [{ label, ...(typeof preview === "string" ? { preview } : {}) }];
  });
  return diffs.length > 0 ? diffs : undefined;
}

export function pendingPrompt(
  input: unknown,
  tool_name?: string,
): {
  prompt?: {
    question: string;
    intent_kind?: string;
    approval_backed?: boolean;
    authorization_url?: string;
    fields?: ResumeFormField[];
    external_tool?: ExternalToolSubject;
    effect?: ConnectorCallSubject;
    subjects?: string[];
    transfer_bytes?: number;
    kind?: string;
    diffs?: ConfirmDiff[];
    device?: LocalConfirmation;
    ask_reason?: string;
    ask_detail?: string;
    handover?: HandoverCard;
    payment_id?: string;
  };
} {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const value = input as Record<string, unknown>;
  if (typeof value.question !== "string" || !value.question.trim()) return {};
  const fields = resumeFormFields(value.fields);
  const externalTool = externalToolSubject(value.external_tool);
  const effect = connectorCallSubject(value.effect);
  const subjects = pendingSubjects(value.pending_output);
  const transferBytes = pendingTransferBytes(value.pending_output);
  const intent = value.commit_intent as { kind?: unknown } | undefined;
  const confirm = tool_name === "ask_user_confirm";
  const confirmKind = confirm && typeof value.kind === "string" ? value.kind : undefined;
  const diffs = confirm ? confirmDiffs(value.diffs) : undefined;
  const device = confirm ? localConfirmationOf(value) : null;
  const handover = handoverCardOf(value);
  const paymentId = device ? pendingPaymentId(value.target) : null;
  let authorizationUrl: string | undefined;
  if (intent?.kind === "oauth_completed" && typeof value.authorization_url === "string") {
    try {
      const url = new URL(value.authorization_url);
      if (
        (url.protocol === "https:" ||
          (url.protocol === "http:" &&
            ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) &&
        !url.username &&
        !url.password
      )
        authorizationUrl = value.authorization_url;
    } catch {}
  }
  return {
    prompt: {
      question: value.question,
      ...(fields ? { fields } : {}),
      ...(typeof intent?.kind === "string" ? { intent_kind: intent.kind } : {}),
      ...(approvalHandleFromElicitationInput(input) ? { approval_backed: true } : {}),
      ...(authorizationUrl ? { authorization_url: authorizationUrl } : {}),
      ...(externalTool ? { external_tool: externalTool } : {}),
      ...(effect ? { effect } : {}),
      ...(subjects ? { subjects } : {}),
      ...(transferBytes ? { transfer_bytes: transferBytes } : {}),
      ...(confirmKind ? { kind: confirmKind } : {}),
      ...(diffs ? { diffs } : {}),
      ...(device ? { device } : {}),
      ...(device && typeof value.ask_reason === "string" ? { ask_reason: value.ask_reason } : {}),
      ...(device && typeof value.ask_detail === "string" ? { ask_detail: value.ask_detail } : {}),
      ...(handover ? { kind: HANDOVER_CARD_KIND, handover } : {}),
      ...(paymentId ? { payment_id: paymentId } : {}),
    },
  };
}

function pendingPaymentId(target: unknown): string | null {
  if (!target || typeof target !== "object") return null;
  const args = (target as { args?: unknown }).args;
  if (!args || typeof args !== "object") return null;
  const id = (args as { payment_id?: unknown }).payment_id;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}
