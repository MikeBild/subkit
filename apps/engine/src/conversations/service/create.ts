import type { SetupJob } from "@shared/setup-jobs.ts";
import type { WorkspaceLanguage } from "@shared/workspace-language.ts";
import { auditAwait } from "../../audit/audit.ts";
import { AuditAction } from "../../audit/types.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { getConnector } from "../../connectors/service.ts";
import { assertInsertRow } from "../../db/assert-insert.ts";
import type { Db } from "../../db/client.ts";
import { hostedQuotaError } from "../../db/hosted-quota-errors.ts";
import { conversations } from "../../db/schema/index.ts";
import { retryTransient } from "../../db/transient.ts";
import { getIntakeItem } from "../../knowledge/intake.ts";
import { log } from "../../logging/index.ts";
import { sampleWorkflow } from "../../onboarding/index.ts";
import { can } from "../../rbac/evaluator.ts";
import { workflowJsonDigest } from "../../workflows/canonical-json.ts";
import { annotateRuntime } from "../../workflows/runtime-annotation.ts";
import { getWorkflow } from "../../workflows/service.ts";
import { WorkflowDefSchema } from "../../workflows/types.ts";
import { resolveAttachmentSlugsInText } from "../attachments.ts";
import {
  createEmptyDraftDocument,
  withFocusedExecution,
  withWorkflowDraft,
} from "../authoring-state/index.ts";
import type { ConversationVisibility } from "../core/access.ts";
import { normalizeTaskRunMarker } from "../core/draft.ts";
import type { ConversationSurface } from "../lifecycle-view.ts";
import { withholdPaymentData } from "../payment-data-guard.ts";
import { appendMessage } from "../persistence/index.ts";
import {
  CorrelationKeyTakenError,
  isCorrelationKeyViolation,
} from "../persistence/open-conversations.ts";
import { type ConversationReference, dedupeReferences } from "../references.ts";
import { listBaselineSlugs, loadActivationCatalog } from "../skill-autoload.ts";
import { deriveConversationTitle } from "../title.ts";
import { reserveFirstConversationTurn } from "../turns.ts";
import type {
  ConversationRecord,
  DraftDocument,
  LatestExecutionSummary,
  TaskRunMarker,
} from "../types.ts";
import { applyCannedMockPlan } from "./mock-plans.ts";
import { rowToRecord } from "./shared.ts";

export interface CreateConversationParams {
  tenant_id: string;
  actor_id: string | null;
  principal?: ResolvedPrincipal | null;
  connector_id?: string | null;
  workflow_id?: string | null;
  focus_execution?: LatestExecutionSummary | null;
  initial_message?: string;
  references?: ConversationReference[] | null;
  memory?: string | null;
  model?: string | null;
  title?: string | null;
  origin_client?: string | null;
  surface?: ConversationSurface | null;
  playground?: boolean;
  setup_sample?: { job: SetupJob; language: WorkspaceLanguage };
  playbook_mode?: "off" | "auto";
  intake_item_ids?: string[] | null;
  task_run?: TaskRunMarker | null;
  visibility?: ConversationVisibility;
  correlation_key?: string | null;
  reserve_first_turn?: boolean;
}

const PLAYGROUND_PRELOADED_SKILL = "workflow-authoring";
const INTAKE_REVIEW_PRELOADED_SKILL = "intake-review-to-knowledge";

function canonicalLabel(value: string, fallback: string): string {
  const normalized = value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} _./-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return normalized || fallback;
}

async function canRead(
  p: CreateConversationParams,
  exec: Db,
  permission: string,
  resource: { type: string; id: string },
): Promise<boolean> {
  if (!p.principal) return true;
  return (
    await can(exec, {
      tenant_id: p.tenant_id,
      principal: p.principal,
      permission,
      resource,
    })
  ).allow;
}

async function canonicalReferences(
  p: CreateConversationParams,
  focus: LatestExecutionSummary | null,
  exec: Db,
): Promise<ConversationReference[]> {
  const refs = [...(p.references ?? [])];
  if (p.workflow_id) {
    const workflow = await getWorkflow(p.tenant_id, p.workflow_id, exec);
    if (
      workflow &&
      (await canRead(p, exec, "workflow:read", { type: "workflow", id: workflow.id }))
    )
      refs.push({
        type: "workflow",
        id: workflow.id,
        label: canonicalLabel(workflow.name, "Workflow"),
      });
  }
  if (p.connector_id) {
    const connector = await getConnector(p.tenant_id, p.connector_id, exec);
    if (
      connector &&
      (await canRead(p, exec, "connector:read", { type: "connector", id: connector.id }))
    )
      refs.push({
        type: "connector",
        id: connector.id,
        label: canonicalLabel(connector.display_name, "Connector"),
      });
  }
  if (
    focus &&
    (await canRead(p, exec, "execution:read", { type: "execution", id: focus.execution_id }))
  ) {
    const workflow = focus.workflow_id
      ? await getWorkflow(p.tenant_id, focus.workflow_id, exec)
      : null;
    const workflowLabel = workflow ? canonicalLabel(workflow.name, "Workflow") : "Workflow";
    refs.push({
      type: "execution",
      id: focus.execution_id,
      label: `${workflowLabel} ${focus.status}`,
    });
  }
  for (const id of p.intake_item_ids ?? []) {
    const item = await getIntakeItem(p.tenant_id, id, exec);
    if (item && (await canRead(p, exec, "intake:read", { type: "intake_item", id: item.id })))
      refs.push({
        type: "intake_item",
        id: item.id,
        label: canonicalLabel(item.title, "Collected item"),
      });
  }
  return dedupeReferences(refs);
}

export interface CreateConversationResult {
  conversation: ConversationRecord;
  initial_message: string | null;
  initial_message_id: string | null;
  references: ConversationReference[] | null;
  user_memory: string | null;
  first_turn_id: string | null;
}

export async function createConversation(
  p: CreateConversationParams,
  exec: Db,
): Promise<CreateConversationResult> {
  const taskRun =
    p.task_run === undefined || p.task_run === null ? null : normalizeTaskRunMarker(p.task_run);
  if (p.task_run !== undefined && p.task_run !== null && !taskRun)
    throw Object.assign(new Error("The task run marker for this conversation is not valid."), {
      code: "task_run_marker_invalid",
    });
  const memory = typeof p.memory === "string" ? p.memory : null;
  const focus = p.focus_execution ?? null;
  const references = await canonicalReferences(p, focus, exec);
  const baseDraft: DraftDocument = focus
    ? withFocusedExecution(createEmptyDraftDocument(), focus)
    : createEmptyDraftDocument();
  const initialDraft = p.setup_sample
    ? withWorkflowDraft(baseDraft, sampleWorkflow(p.setup_sample.job, p.setup_sample.language))
    : baseDraft;
  const playground = p.playground === true;
  const targetWorkflowId = playground ? null : (p.workflow_id ?? focus?.workflow_id ?? null);
  if (playground || p.setup_sample || p.intake_item_ids?.length || taskRun) {
    initialDraft.session = {
      ...(playground ? { playground: true } : {}),
      ...(p.setup_sample
        ? {
            setup_sample: {
              ...p.setup_sample,
              definition_digest: workflowJsonDigest(
                annotateRuntime(WorkflowDefSchema.parse(initialDraft.workflow)),
              ),
            },
          }
        : {}),
      ...(p.intake_item_ids?.length ? { intake_item_ids: [...new Set(p.intake_item_ids)] } : {}),
      ...(p.intake_item_ids?.length ? { intake_review_locked: true } : {}),
      ...(taskRun ? { task_run: taskRun } : {}),
    };
  }
  const catalog = await loadActivationCatalog(p.tenant_id, exec);
  const baselineSlugs = listBaselineSlugs(catalog);
  const seedSlugs = [
    ...new Set([
      ...baselineSlugs,
      ...(playground ? [PLAYGROUND_PRELOADED_SKILL] : []),
      ...(p.intake_item_ids?.length &&
      catalog.some((skill) => skill.slug === INTAKE_REVIEW_PRELOADED_SKILL)
        ? [INTAKE_REVIEW_PRELOADED_SKILL]
        : []),
    ]),
  ];
  const auditActor = p.principal
    ? { actor_type: p.principal.kind, actor_id: p.principal.id }
    : { actor_type: "unknown" as const, actor_id: null };
  const created = await retryTransient(
    () => {
      const records: Array<() => void> = [];
      const afterCommit = (record: () => void) => records.push(record);
      return exec.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(conversations)
          .values({
            tenant_id: p.tenant_id,
            target_connector_id: p.connector_id ?? null,
            target_workflow_id: targetWorkflowId,
            task_id: taskRun?.task_id ?? null,
            focus_execution_id: focus?.execution_id ?? null,
            correlation_key: p.correlation_key ?? null,
            status: "active",
            draft: initialDraft,
            playbook_mode: p.playbook_mode ?? "auto",
            owner_id: p.actor_id ?? null,
            origin_client: p.origin_client ?? null,
            surface: p.surface ?? null,
            visibility: p.visibility ?? "private",
            title_locked: typeof p.title === "string" && p.title.trim().length > 0,
            loaded_skills: seedSlugs.map((slug) => ({ slug, last_turn: 0 })),
            ...(p.model ? { model: p.model } : {}),
            ...(p.title ? { title: p.title } : {}),
            ...(memory ? { memory } : {}),
          })
          .returning();
        assertInsertRow(inserted, "conversations");
        const firstTurnId = p.reserve_first_turn
          ? await reserveFirstConversationTurn(tx, p.tenant_id, inserted.id, afterCommit)
          : null;
        await auditAwait(
          {
            tenant_id: p.tenant_id,
            ...auditActor,
            action: AuditAction.CONVERSATION_CREATED,
            resource_type: "conversation",
            resource_id: inserted.id,
            result: "success",
            metadata: {
              connector_id: p.connector_id ?? null,
              workflow_id: targetWorkflowId,
              execution_id: focus?.execution_id ?? null,
              owner_id: p.actor_id ?? null,
              model: p.model ?? null,
              title: p.title ?? null,
              memory_included: Boolean(memory),
              playground,
              correlated: Boolean(p.correlation_key),
            },
          },
          tx,
          { afterCommit },
        );
        if (memory) {
          await auditAwait(
            {
              tenant_id: p.tenant_id,
              ...auditActor,
              action: AuditAction.CONVERSATION_MEMORY_INJECTED,
              resource_type: "conversation",
              resource_id: inserted.id,
              result: "success",
              metadata: { bytes: memory.length },
            },
            tx,
            { afterCommit },
          );
        }
        return { row: inserted, records, firstTurnId };
      });
    },
    {
      label: "conversation_create_hosted_quota",
      shouldRetry: (error) => hostedQuotaError(error)?.code === "40001",
    },
  ).catch((error: unknown) => {
    if (p.correlation_key && isCorrelationKeyViolation(error)) throw new CorrelationKeyTakenError();
    throw error;
  });
  const row = created.row;
  log.conversation.created({
    conversation_id: row.id,
    tenant_id: p.tenant_id,
    actor_id: p.actor_id,
    connector_id: p.connector_id ?? null,
    workflow_id: targetWorkflowId,
    has_initial_message: Boolean(p.initial_message),
    memory_included: Boolean(memory),
  });
  for (const record of created.records) record();

  if (p.initial_message)
    await applyCannedMockPlan({
      tenant_id: p.tenant_id,
      conversation_id: row.id,
      message: p.initial_message,
      connector_id: p.connector_id ?? null,
    });

  let initialMessage: string | null = null;
  let initialMessageId: string | null = null;
  if (p.initial_message) {
    const rewrite = await resolveAttachmentSlugsInText(p.initial_message, {
      db: exec,
      tenant_id: p.tenant_id,
      conversation_id: row.id,
      ...(p.principal !== undefined ? { principal: p.principal } : {}),
    });
    initialMessage = withholdPaymentData(rewrite.text).text;
    const persistedReferences = references.length > 0 ? references : null;
    const initialText = initialMessage;
    initialMessageId = await retryTransient(
      () =>
        exec.transaction((tx) =>
          appendMessage(tx, p.tenant_id, row.id, "user", {
            text: initialText,
            ...(persistedReferences ? { references: persistedReferences } : {}),
          }),
        ),
      {
        label: "conversation_message_hosted_quota",
        shouldRetry: (error) => hostedQuotaError(error)?.code === "40001",
      },
    );
    if (row.title === null) {
      row.title = deriveConversationTitle({ text: initialMessage });
    }
  }

  return {
    conversation: rowToRecord(row),
    initial_message: initialMessage,
    initial_message_id: initialMessageId,
    references: references.length > 0 ? references : null,
    user_memory: memory,
    first_turn_id: created.firstTurnId,
  };
}
