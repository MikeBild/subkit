import { FINAL_RUN_LINK_FIELD, FINAL_RUN_LINK_TOOL } from "@shared/final-run-link.ts";
import type { ResolvedPrincipal } from "../auth/index.ts";
import type { Db } from "../db/index.ts";
import { logger } from "../logging/index.ts";
import { can } from "../rbac/index.ts";
import { hashToolArgs, lookupApprovalPortalToken, requestApproval } from "../tools/index.ts";
import { loadDraft } from "./draft.ts";
import { finalRunDraftDigest } from "./final-run-draft.ts";
import {
  findFinalRunCardByLink,
  readFinalRunApproval,
} from "./persistence/final-run-link-store.ts";
import { principalReviewSession } from "./persistence/workflow-review-view.ts";

export interface FinalRunLinkBinding {
  conversation_id: string;
  elicitation_id: string;
  draft_digest: string;
}

export interface FinalRunLink {
  elicitation_id: string;
  fields: Record<string, unknown>;
}

export async function requestFinalRunLink(
  db: Db,
  p: {
    principal: ResolvedPrincipal;
    surface: string | undefined;
    conversation_id: string;
    draft_digest: string;
  },
): Promise<FinalRunLink | null> {
  const approval_id = crypto.randomUUID();
  const elicitation_id = crypto.randomUUID();
  const binding: FinalRunLinkBinding = {
    conversation_id: p.conversation_id,
    elicitation_id,
    draft_digest: p.draft_digest,
  };
  try {
    const requested = await requestApproval({
      db,
      principal: p.principal,
      approval_id,
      tool: FINAL_RUN_LINK_TOOL,
      surface: p.surface === "mcp" ? "mcp" : "chat",
      via: p.surface === "mcp" ? "mcp" : "chat",
      reason: "write_gate",
      execution_mode: null,
      args: { ...binding },
    });
    if (!requested.approval_url) return null;
    return {
      elicitation_id,
      fields: {
        approval_url: requested.approval_url,
        [FINAL_RUN_LINK_FIELD]: { approval_id },
      },
    };
  } catch (error) {
    logger.warn({
      module: "conversation",
      action: "final_run.link_unavailable",
      msg: "the final-run card was not opened off the web because its link could not be issued",
      tenant_id: p.principal.tenant_id,
      conversation_id: p.conversation_id,
      error_message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export type FinalRunLinkResolution =
  | {
      status: "open";
      conversation_id: string;
      elicitation_id: string;
      expires_at: string;
    }
  | { status: "unknown" | "expired" | "used" | "forbidden" | "changed" | "session_required" };

export async function resolveFinalRunLink(
  db: Db,
  p: { grant: string; principal: ResolvedPrincipal },
): Promise<FinalRunLinkResolution> {
  if (!principalReviewSession(p.principal)) return { status: "session_required" };
  const lookup = await lookupApprovalPortalToken(db, p.grant);
  if (lookup.status === "expired") return { status: "expired" };
  if (lookup.status !== "found" || lookup.view.tool !== FINAL_RUN_LINK_TOOL)
    return { status: "unknown" };
  const view = lookup.view;
  if (view.tenant_id !== p.principal.tenant_id) return { status: "forbidden" };
  const approval = await readFinalRunApproval(db, view.tenant_id, view.approval_id);
  if (!approval) return { status: "unknown" };
  if (approval.expired) return { status: "expired" };
  if (approval.principal_id !== p.principal.id) return { status: "forbidden" };
  if (view.state !== "pending") return { status: "used" };
  const card = await findFinalRunCardByLink(db, view.tenant_id, view.approval_id);
  if (!card) return { status: "unknown" };
  if (card.status !== "pending") return { status: "used" };
  const digest = (card.input as { draft_digest?: unknown } | null)?.draft_digest;
  if (
    typeof digest !== "string" ||
    hashToolArgs({
      conversation_id: card.conversation_id,
      elicitation_id: card.id,
      draft_digest: digest,
    }) !== approval.args_hash
  )
    return { status: "unknown" };
  const permission = await can(db, {
    tenant_id: view.tenant_id,
    principal: p.principal,
    permission: "workflow:write",
  });
  if (!permission.allow) return { status: "forbidden" };
  const draft = await loadDraft(view.tenant_id, card.conversation_id, db, p.principal);
  if (finalRunDraftDigest(draft) !== digest) return { status: "changed" };
  return {
    status: "open",
    conversation_id: card.conversation_id,
    elicitation_id: card.id,
    expires_at: view.expires_at.toISOString(),
  };
}
