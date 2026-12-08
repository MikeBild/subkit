import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import { and, eq, sql } from "drizzle-orm";
import { browserSessionForPrincipal } from "../../../auth/browser-session.ts";
import { bindPersistedWorkflow } from "../../../conversations/authoring-state/index.ts";
import { appendSnapshot, loadDraft } from "../../../conversations/draft.ts";
import { listElicitationsForConversation } from "../../../conversations/elicitations.ts";
import { isFinalRunCard } from "../../../conversations/final-run-confirm.ts";
import { finalRunDraftDigest } from "../../../conversations/final-run-draft.ts";
import { finalCardNotes } from "../../../conversations/final-run-open.ts";
import { insertFinalRunCard } from "../../../conversations/persistence/final-run-store.ts";
import { assertConversationWriter } from "../../../conversations/public/lifecycle.ts";
import { conversations } from "../../../db/schema/index.ts";
import { sampleWorkflow } from "../../../onboarding/sample-workflow.ts";
import { workflowSlug } from "../../../workflows/core/definition.ts";
import {
  saveWorkflowDraft,
  WorkflowDefSchema,
  workflowJsonDigest,
} from "../../../workflows/index.ts";
import { annotateRuntime } from "../../../workflows/runtime-annotation.ts";
import { BadRequestError, NotFoundError } from "../../errors.ts";
import { requireAuth } from "../../middleware/auth.ts";
import { ensurePermission } from "../../middleware/require-permission.ts";
import type { AppEnv } from "../../openapi.ts";
import { conversationLocale } from "./locale.ts";

const route = createRoute({
  method: "post",
  path: "/v1/conversations/{id}/setup-sample/final-run",
  tags: ["conversations"],
  summary: "Save a setup sample and open its final-run card",
  security: [{ bearerAuth: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    201: {
      description: "Saved draft with final-run card",
      content: {
        "application/json": { schema: z.object({ elicitation_id: z.string().uuid() }) },
      },
    },
  },
});

export function registerSetupSampleRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(route, async (c) => {
    const principal = requireAuth(c);
    const db = c.get("db");
    const { id } = c.req.valid("param");
    if (!(await browserSessionForPrincipal(c.req.raw, principal)))
      throw new NotFoundError("conversation");
    await ensurePermission(c, "workflow:write", undefined);
    await assertConversationWriter(db, {
      tenant_id: principal.tenant_id,
      conversation_id: id,
      actor_id: principal.id,
      principal,
    });
    const elicitationId = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`setup-sample-final-card:${principal.tenant_id}:${id}`}, 0))`,
      );
      const draft = await loadDraft(principal.tenant_id, id, tx, principal);
      const setup = draft.session?.setup_sample;
      if (!setup || !draft.workflow)
        throw new BadRequestError("This conversation has no setup sample.");
      const definition = WorkflowDefSchema.parse(sampleWorkflow(setup.job, setup.language));
      if (
        workflowJsonDigest(annotateRuntime(WorkflowDefSchema.parse(draft.workflow))) !==
        setup.definition_digest
      )
        throw new BadRequestError("The setup sample has changed.");
      if (!finalRunDraftDigest(draft))
        throw new BadRequestError("A successful setup sample preview is required before saving.");
      const pending = (await listElicitationsForConversation(principal.tenant_id, id, tx)).find(
        (elicitation) => elicitation.status === "pending" && isFinalRunCard(elicitation),
      );
      if (pending) return pending.id;
      const saved = await saveWorkflowDraft(
        {
          tenant_id: principal.tenant_id,
          def: definition,
          actor_id: principal.id,
          actor_type: "user",
          request_source: "ui",
        },
        tx,
      );
      if (!("draft" in saved)) throw new BadRequestError(saved.errors.join(" "));
      if (
        saved.draft.current_version_id !== null ||
        workflowJsonDigest(annotateRuntime(saved.draft.definition)) !== setup.definition_digest
      )
        throw new BadRequestError("The setup sample draft could not be saved.");
      const bound = bindPersistedWorkflow(draft, {
        kind: "workflow",
        id: saved.draft.workflow_id,
        slug: workflowSlug(saved.draft.definition.name, saved.draft.workflow_id),
        name: saved.draft.definition.name,
        version_id: saved.draft.version_id,
        version: saved.draft.version,
        environment: null,
        saved_at: new Date().toISOString(),
        draft_version_id: saved.draft.version_id,
        current_version_id: saved.draft.current_version_id,
        persistence_kind: "draft",
      });
      const [target] = await tx
        .select({ target_workflow_id: conversations.target_workflow_id })
        .from(conversations)
        .where(and(eq(conversations.tenant_id, principal.tenant_id), eq(conversations.id, id)))
        .limit(1);
      if (target?.target_workflow_id && target.target_workflow_id !== saved.draft.workflow_id)
        throw new BadRequestError("This conversation already targets another workflow.");
      if (!target?.target_workflow_id)
        await tx
          .update(conversations)
          .set({ target_workflow_id: saved.draft.workflow_id, updated_at: new Date() })
          .where(and(eq(conversations.tenant_id, principal.tenant_id), eq(conversations.id, id)));
      await appendSnapshot(principal.tenant_id, id, bound, tx);
      const copy =
        FINAL_RUN_CARD_COPY[
          conversationLocale(c.req.header("cookie"), c.req.header("accept-language"))
        ];
      const opened = await insertFinalRunCard(tx, {
        tenant_id: principal.tenant_id,
        conversation_id: id,
        text: copy.text,
        summary: copy.summary,
        input: {
          question: copy.question,
          kind: "save_workflow_draft",
          summary: copy.summary,
          commit_intent: { kind: "save_workflow_draft", payload: {}, description: copy.summary },
          draft_digest: finalRunDraftDigest(bound),
          ...finalCardNotes(principal.tenant_id, bound),
        },
      });
      return opened.elicitation_id;
    });
    return c.json({ elicitation_id: elicitationId }, 201);
  });
}
