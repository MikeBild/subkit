import { z } from "@hono/zod-openapi";
import type { PgBoss } from "pg-boss";
import { AuditAction } from "../../audit/types.ts";
import { browserSessionForPrincipal, verifyBrowserCsrf } from "../../auth/browser-session.ts";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import {
  type FinalRunLinkResolution,
  resolveFinalRunLink,
} from "../../conversations/public/elicitation.ts";
import {
  type FinalizeFollowUp,
  finalizeWorkflowReview,
  getWorkflowReview,
  prepareWorkflowReview,
  WorkflowReviewError,
} from "../../conversations/public/tool-contract.ts";
import { HttpError } from "../../http/errors.ts";
import { enqueueElicitationResume, getBoss } from "../../queue/index.ts";
import {
  FinalizeWorkflowReviewSchema,
  PrepareWorkflowReviewSchema,
  WorkflowReviewReceiptSchema,
} from "../../workflows/review-receipt.ts";
import { requireBrowserSession } from "./browser-session.ts";
import {
  defineOperation,
  isRejection,
  type OperationScope,
  type Rejection,
  type RejectionStatus,
  reject,
} from "./index.ts";

const ConversationParam = z.object({ id: z.string().uuid() });
const ReviewParam = ConversationParam.extend({ receipt_id: z.string().uuid() });

type Receipt = z.infer<typeof WorkflowReviewReceiptSchema>;

interface PrepareInput {
  readonly id: string;
  readonly raw: unknown;
}

interface ReviewInput {
  readonly id: string;
  readonly receipt_id: string;
}

interface FinalizeInput extends ReviewInput {
  readonly raw: unknown;
}

const REJECTION_STATUSES: ReadonlySet<number> = new Set<RejectionStatus>([
  400, 401, 403, 404, 409, 410, 413, 422, 429,
]);

const PERMISSIONS = {
  permission: "conversation:approve",
  alternatePermissions: ["workflow:write"],
};

function reviewRejection(error: unknown): Rejection {
  if (!(error instanceof WorkflowReviewError)) throw error;
  if (!REJECTION_STATUSES.has(error.status))
    throw new HttpError(error.status, error.code, error.message);
  return reject.status(error.status as RejectionStatus, error.code, error.message);
}

async function browserHuman(
  scope: OperationScope,
  write: boolean,
): Promise<{ principal: ResolvedPrincipal; session_id: string; request: Request } | Rejection> {
  const principal = scope.principal;
  const request = scope.request;
  if (!principal || !request) return reject.unauthorized();
  const signedIn = requireBrowserSession(
    principal,
    "a signed-in browser session is required to review a workflow",
  );
  if (isRejection(signedIn)) return signedIn;
  const session = await browserSessionForPrincipal(request, principal);
  if (!session) return reject.status(403, "human_session_required", "human session required");
  if (
    write &&
    (request.headers.get("sec-fetch-site") === "cross-site" ||
      !(await verifyBrowserCsrf(request.headers.get("x-subkit-csrf") ?? "", session)))
  )
    return reject.status(403, "csrf_rejected", "valid browser CSRF proof required");
  return { principal, session_id: session.session_id, request };
}

function queueOf(scope: OperationScope): PgBoss | undefined {
  if (scope.boss) return scope.boss;
  try {
    return getBoss();
  } catch {
    return undefined;
  }
}

function followUp(scope: OperationScope): FinalizeFollowUp {
  const boss = queueOf(scope);
  return {
    boss,
    ...(boss ? { resume: (request) => enqueueElicitationResume(request, scope.db, boss) } : {}),
  };
}

function same<T>(result: T): T {
  return result;
}

const prepare = defineOperation<PrepareInput, Receipt>({
  id: "conversation.workflow_review.prepare",
  ...PERMISSIONS,
  effect: "write",
  audit: AuditAction.WORKFLOW_REVIEW_PREPARED,
  async handler(scope, { id, raw }) {
    const human = await browserHuman(scope, true);
    if ("rejected" in human) return human;
    return prepareWorkflowReview(
      {
        tenant_id: scope.tenant_id,
        conversation_id: id,
        principal: human.principal,
        session_id: human.session_id,
        raw,
      },
      scope.db,
    ).catch(reviewRejection);
  },
  http: {
    method: "post",
    path: "/v1/conversations/{id}/workflow-reviews",
    tags: ["conversations"],
    params: ConversationParam,
    body: PrepareWorkflowReviewSchema,
    response: WorkflowReviewReceiptSchema,
    success: { status: 201, description: "Prepared review" },
    errors: {
      409: "Stale review (workflow_review_stale): prepare it again",
      403: "Human session required",
      410: "Review expired, or the save confirmation was superseded (review_elicitation_unavailable)",
      422: "Review blocked; the message names the reason",
    },
    toInput: ({ param, json }) => ({ id: (param as { id: string }).id, raw: json }),
    toBody: same,
  },
});

const get = defineOperation<ReviewInput, Receipt>({
  id: "conversation.workflow_review.get",
  ...PERMISSIONS,
  effect: "read",
  async handler(scope, { id, receipt_id }) {
    const human = await browserHuman(scope, false);
    if ("rejected" in human) return human;
    return getWorkflowReview(
      {
        tenant_id: scope.tenant_id,
        conversation_id: id,
        receipt_id,
        principal: human.principal,
        session_id: human.session_id,
      },
      scope.db,
    ).catch(reviewRejection);
  },
  http: {
    method: "get",
    path: "/v1/conversations/{id}/workflow-reviews/{receipt_id}",
    tags: ["conversations"],
    params: ReviewParam,
    response: WorkflowReviewReceiptSchema,
    success: { status: 200, description: "Workflow review" },
    errors: { 404: "Review not found", 403: "Human session required" },
    toInput: ({ param }) => param as ReviewInput,
    toBody: same,
  },
});

const finalize = defineOperation<FinalizeInput, Receipt>({
  id: "conversation.workflow_review.finalize",
  ...PERMISSIONS,
  effect: "write",
  audit: AuditAction.WORKFLOW_REVIEW_COMPLETED,
  async handler(scope, { id, receipt_id, raw }) {
    const human = await browserHuman(scope, true);
    if ("rejected" in human) return human;
    return finalizeWorkflowReview(
      {
        tenant_id: scope.tenant_id,
        conversation_id: id,
        receipt_id,
        principal: human.principal,
        request: human.request,
        raw,
      },
      scope.db,
      followUp(scope),
    ).catch(reviewRejection);
  },
  http: {
    method: "post",
    path: "/v1/conversations/{id}/workflow-reviews/{receipt_id}/finalize",
    tags: ["conversations"],
    params: ReviewParam,
    body: FinalizeWorkflowReviewSchema,
    response: WorkflowReviewReceiptSchema,
    success: { status: 200, description: "Completed review" },
    errors: {
      409: "Stale review (workflow_review_stale): prepare it again",
      403: "Human session required",
      404: "Review not found",
      410: "Review expired",
      422: "Review blocked; the message names the reason",
    },
    toInput: ({ param, json }) => ({ ...(param as ReviewInput), raw: json }),
    toBody: same,
  },
});

const FinalRunLinkBody = z
  .object({ grant: z.string().min(1).max(200) })
  .openapi("FinalRunLinkResolve");

const FinalRunLinkSchema = z
  .object({
    status: z.enum([
      "open",
      "unknown",
      "expired",
      "used",
      "forbidden",
      "changed",
      "session_required",
    ]),
    conversation_id: z.string().uuid().optional(),
    elicitation_id: z.string().uuid().optional(),
    expires_at: z.string().optional(),
  })
  .openapi("FinalRunLink");

const resolveLink = defineOperation<{ grant: string }, FinalRunLinkResolution>({
  id: "conversation.final_run_link.resolve",
  ...PERMISSIONS,
  effect: "read",
  async handler(scope, { grant }) {
    const human = await browserHuman(scope, false);
    if ("rejected" in human) return human;
    return resolveFinalRunLink(scope.db, { grant, principal: human.principal });
  },
  http: {
    method: "post",
    path: "/v1/final-run-links/resolve",
    tags: ["conversations"],
    body: FinalRunLinkBody,
    response: FinalRunLinkSchema,
    success: { status: 200, description: "The final-run card this link opens, or why it does not" },
    errors: { 403: "Human session required" },
    toInput: ({ json }) => ({ grant: (json as { grant: string }).grant }),
    toBody: same,
  },
});

export const conversationWorkflowReviewOperations = { prepare, get, finalize, resolveLink };
