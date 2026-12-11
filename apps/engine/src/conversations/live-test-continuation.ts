import type { PgBoss } from "pg-boss";
import type { ResolvedPrincipal } from "../auth/types.ts";
import type { Db } from "../db/client.ts";
import { runWorkflow } from "../execution/use-cases/run-workflow.ts";
import { errorFields, logger } from "../logging/index.ts";
import { workflowJsonDigest } from "../workflows/canonical-json.ts";
import { getWorkflow } from "../workflows/service.ts";
import { canWriteConversation, conversationViewerOf } from "./core/access.ts";
import { appendSnapshot, loadDraft } from "./draft.ts";
import { turnExecutionSuppression } from "./execution-suppression.ts";
import { loadConversationAccess } from "./persistence/conversation-access.ts";
import { isNewerWorkflowVersion } from "./persistence/workflow-version-order.ts";
import type { DraftDocument } from "./types.ts";

export type LiveTestBlockedReason =
  | "queue_unavailable"
  | "conversation_forbidden"
  | "execution_suppressed"
  | "version_not_current"
  | "run_rejected"
  | "enqueue_failed"
  | "run_failed";

export type LiveTestContinuationResult =
  | { state: "not_requested" }
  | { state: "blocked"; reason: LiveTestBlockedReason; execution_id?: string }
  | { state: "queued" | "running" | "succeeded" | "failed"; execution_id: string };

type PendingLiveTest = NonNullable<NonNullable<DraftDocument["session"]>["live_test"]>;

interface ContinuationInput {
  db: Db;
  principal: ResolvedPrincipal;
  conversation_id: string | undefined;
  workflow_id: string;
  workflow_version_id: string;
  execution_environment?: "dev" | "prod" | undefined;
  boss: PgBoss | undefined;
}

function blocked(reason: LiveTestBlockedReason, execution_id?: string): LiveTestContinuationResult {
  return execution_id ? { state: "blocked", reason, execution_id } : { state: "blocked", reason };
}

async function liveTestForApprovedVersion(
  input: ContinuationInput & { conversation_id: string },
  draft: DraftDocument,
  live_test: PendingLiveTest,
  current_version_id: string | null,
): Promise<PendingLiveTest | null> {
  if (live_test.workflow_version_id === input.workflow_version_id) return live_test;
  if (
    current_version_id !== input.workflow_version_id ||
    !(await isNewerWorkflowVersion(input.db, {
      tenant_id: input.principal.tenant_id,
      workflow_id: input.workflow_id,
      earlier_id: live_test.workflow_version_id,
      later_id: input.workflow_version_id,
    }))
  )
    return null;
  const rekeyed: PendingLiveTest = {
    ...live_test,
    workflow_version_id: input.workflow_version_id,
    idempotency_key: `conversation-live-test:${input.conversation_id}:${input.workflow_version_id}:${live_test.input_digest}`,
    state: "pending",
    execution_id: null,
  };
  await appendSnapshot(
    input.principal.tenant_id,
    input.conversation_id,
    { ...draft, session: { ...(draft.session ?? {}), live_test: rekeyed } },
    input.db,
  );
  return rekeyed;
}

export async function continueConversationLiveTest(
  input: ContinuationInput,
): Promise<LiveTestContinuationResult> {
  const conversation_id = input.conversation_id;
  if (!conversation_id) return { state: "not_requested" };
  const tenant_id = input.principal.tenant_id;
  if (!input.boss) return blocked("queue_unavailable");
  const facts = await loadConversationAccess(input.db, tenant_id, conversation_id);
  if (
    !facts ||
    (facts.row.owner_id !== null &&
      !canWriteConversation(conversationViewerOf(input.principal), facts.row))
  )
    return blocked("conversation_forbidden");
  const draft = await loadDraft(tenant_id, conversation_id, input.db, input.principal);
  const pending = draft.session?.live_test;
  const environment = input.execution_environment ?? pending?.environment;
  if (
    !pending ||
    !environment ||
    pending.workflow_id !== input.workflow_id ||
    pending.input_digest !== workflowJsonDigest(pending.input) ||
    pending.state === "succeeded"
  )
    return { state: "not_requested" };
  if ((await turnExecutionSuppression({ db: input.db, tenant_id, conversation_id })).live)
    return blocked("execution_suppressed");
  const workflow = await getWorkflow(tenant_id, input.workflow_id, input.db);
  if (!workflow || workflow.current_version_id !== input.workflow_version_id)
    return blocked("version_not_current");
  const live_test = await liveTestForApprovedVersion(
    { ...input, conversation_id },
    draft,
    pending,
    workflow.current_version_id,
  );
  if (!live_test) return { state: "not_requested" };
  const outcome = await runWorkflow(
    {
      principal: input.principal,
      workflow_id: input.workflow_id,
      workflow_version_id: input.workflow_version_id,
      expected_workflow_version_id: input.workflow_version_id,
      execution_environment: environment,
      request_source: "chat",
      input: live_test.input,
      idempotency_key: live_test.idempotency_key,
      authorization: {
        kind: "gate",
        via: "chat",
        workflow_slug: workflow.slug,
        tool: "run_workflow",
      },
      dispatch: { mode: "enqueue", boss: input.boss },
    },
    { db: input.db },
  ).catch((error: unknown) => {
    logger.error({
      module: "conversation",
      action: "live_test.run_failed",
      msg: "the single run requested with the approval could not be started",
      tenant_id,
      conversation_id,
      workflow_id: input.workflow_id,
      workflow_version_id: input.workflow_version_id,
      ...errorFields(error),
    });
    return null;
  });
  if (!outcome) return blocked("run_failed");
  if (outcome.kind === "rejected") {
    logger.warn({
      module: "conversation",
      action: "live_test.run_rejected",
      msg: "the single run requested with the approval was rejected",
      tenant_id,
      conversation_id,
      workflow_id: input.workflow_id,
      workflow_version_id: input.workflow_version_id,
      code: outcome.code,
    });
    return blocked("run_rejected");
  }
  const admitted = outcome.admitted;
  if (outcome.kind === "replayed")
    return {
      state:
        admitted.status === "succeeded"
          ? "succeeded"
          : admitted.status === "running"
            ? "running"
            : "failed",
      execution_id: admitted.execution_id,
    };
  if (outcome.kind === "enqueue_failed") return blocked("enqueue_failed", admitted.execution_id);
  return { state: "queued", execution_id: admitted.execution_id };
}
