import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import type { WorkspaceLanguage } from "@shared/workspace-language.ts";
import { browserSessionForPrincipal, type ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { sampleWorkflow, setupSampleActions } from "../onboarding/index.ts";
import {
  annotateRuntime,
  getWorkflowDraft,
  saveWorkflowDraft,
  WorkflowDefSchema,
  type WorkflowDraftView,
  workflowJsonDigest,
  workflowSlug,
} from "../workflows/index.ts";
import { bindPersistedWorkflow } from "./authoring-state/index.ts";
import { appendSnapshot, loadDraft } from "./draft.ts";
import { listElicitationsForConversation } from "./elicitations.ts";
import { isFinalRunCard } from "./final-run-confirm.ts";
import { finalRunDraftDigest } from "./final-run-draft.ts";
import { finalCardNotes } from "./final-run-open.ts";
import {
  bindSetupSampleFinalRun,
  insertFinalRunCard,
  lockSetupSampleFinalRun,
} from "./persistence/final-run-store.ts";
import { assertConversationWriter } from "./public/lifecycle.ts";

type SetupSampleFinalRunResult =
  | { ok: true; elicitation_id: string }
  | { ok: false; reason: "not_found" | "bad_request"; message: string };

export async function openSetupSampleFinalRun(p: {
  db: Db;
  principal: ResolvedPrincipal;
  request: Request;
  conversation_id: string;
  locale: WorkspaceLanguage;
}): Promise<SetupSampleFinalRunResult> {
  if (!(await browserSessionForPrincipal(p.request, p.principal)))
    return { ok: false, reason: "not_found", message: "conversation" };
  await assertConversationWriter(p.db, {
    tenant_id: p.principal.tenant_id,
    conversation_id: p.conversation_id,
    actor_id: p.principal.id,
    principal: p.principal,
  });
  try {
    const elicitation_id = await p.db.transaction(async (tx) => {
      await lockSetupSampleFinalRun(tx, {
        tenant_id: p.principal.tenant_id,
        conversation_id: p.conversation_id,
      });
      const draft = await loadDraft(p.principal.tenant_id, p.conversation_id, tx, p.principal);
      const setup = draft.session?.setup_sample;
      if (!setup || !draft.workflow) throw new Error("This conversation has no setup sample.");
      const definition = WorkflowDefSchema.parse(sampleWorkflow(setup.job, setup.language));
      if (
        workflowJsonDigest(annotateRuntime(WorkflowDefSchema.parse(draft.workflow))) !==
        setup.definition_digest
      )
        throw new Error("The setup sample has changed.");
      if (!finalRunDraftDigest(draft))
        throw new Error("A successful setup sample preview is required before saving.");
      const pending = (
        await listElicitationsForConversation(p.principal.tenant_id, p.conversation_id, tx)
      ).find((elicitation) => elicitation.status === "pending" && isFinalRunCard(elicitation));
      if (pending) return pending.id;
      const available = await setupSampleActions(
        tx,
        p.principal,
        setup.job,
        p.request,
        setup.language,
      );
      let saved: WorkflowDraftView;
      if (available?.sample_to_save) {
        const created = await saveWorkflowDraft(
          {
            tenant_id: p.principal.tenant_id,
            def: definition,
            actor_id: p.principal.id,
            actor_type: "user",
            request_source: "ui",
          },
          tx,
        );
        if (!("draft" in created)) throw new Error(created.errors.join(" "));
        saved = created.draft;
      } else if (available?.sample_for_review) {
        const existing = await getWorkflowDraft(
          p.principal.tenant_id,
          available.sample_for_review.workflow_id,
          tx,
        );
        if (!existing || existing.version_id !== available.sample_for_review.version_id)
          throw new Error("The setup sample draft has changed.");
        saved = existing;
      } else {
        throw new Error("This setup sample is not available for final review.");
      }
      if (
        saved.current_version_id !== null ||
        workflowJsonDigest(annotateRuntime(saved.definition)) !== setup.definition_digest
      )
        throw new Error("The setup sample draft could not be saved.");
      if (
        !(await bindSetupSampleFinalRun(tx, {
          tenant_id: p.principal.tenant_id,
          conversation_id: p.conversation_id,
          workflow_id: saved.workflow_id,
        }))
      )
        throw new Error("This conversation already targets another workflow.");
      const bound = bindPersistedWorkflow(draft, {
        kind: "workflow",
        id: saved.workflow_id,
        slug: workflowSlug(saved.definition.name, saved.workflow_id),
        name: saved.definition.name,
        version_id: saved.version_id,
        version: saved.version,
        environment: null,
        saved_at: new Date().toISOString(),
        draft_version_id: saved.version_id,
        current_version_id: saved.current_version_id,
        persistence_kind: "draft",
      });
      await appendSnapshot(p.principal.tenant_id, p.conversation_id, bound, tx);
      const copy = FINAL_RUN_CARD_COPY[p.locale];
      const opened = await insertFinalRunCard(tx, {
        tenant_id: p.principal.tenant_id,
        conversation_id: p.conversation_id,
        text: copy.probed,
        summary: copy.summary,
        input: {
          question: copy.question,
          kind: "save_workflow_draft",
          summary: copy.summary,
          commit_intent: { kind: "save_workflow_draft", payload: {}, description: copy.summary },
          draft_digest: finalRunDraftDigest(bound),
          ...finalCardNotes(p.principal.tenant_id, bound),
        },
      });
      return opened.elicitation_id;
    });
    return { ok: true, elicitation_id };
  } catch (error) {
    return {
      ok: false,
      reason: "bad_request",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
