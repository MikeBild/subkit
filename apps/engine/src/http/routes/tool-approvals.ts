import { createHash } from "node:crypto";
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import { FINAL_RUN_CARD_PATH, FINAL_RUN_LINK_TOOL } from "@shared/final-run-link.ts";
import {
  applyApprovalProposal,
  isRejection,
  WORKSPACE_APPROVAL_CHANGE_TOOL,
} from "../../api/index.ts";
import { cockpitInstallationIdFromPath } from "../../auth/index.ts";
import { getConfig } from "../../config/loader.ts";
import {
  approvalConversationId,
  completeApprovalBackedElicitation,
} from "../../conversations/public/authoring.ts";
import {
  inTaskRunApprovalTrace,
  type TaskRunApprovalRefusal,
  taskRunApprovalRefusal,
} from "../../conversations/public/lifecycle.ts";
import type { Db } from "../../db/client.ts";
import { isTimeZone } from "../../identity/index.ts";
import { logger } from "../../logging/index.ts";
import { enqueueApprovalElicitationResume, getBoss } from "../../queue/index.ts";
import {
  APPROVAL_PORTAL_PATH,
  type ApprovalPortalView,
  declineApproval,
  findActiveApproverEmail,
  findWorkspaceTimeZone,
  grantApproval,
  isEgressAdministrator,
  lookupApprovalPortalToken,
  normalizeApprovalGrant,
} from "../../tools/index.ts";
import type { AppEnv } from "../openapi.ts";
import { redirectToSignIn } from "./browser-sign-in.ts";
import {
  deriveSessionSecret,
  parseFormBody,
  resolveSession,
  sessionIsLive,
  signCsrfToken,
  verifyCsrfToken,
} from "./oauth/shared.ts";
import { localeCookie, type PageLook, resolvePageLook } from "./oauth/ui.ts";
import { approvalCopy, approvalDenialCopy } from "./tool-approval-copy.ts";
import {
  answeredResult,
  buildApprovalDecisionHtml,
  type DecisionResult,
  decidedResult,
  decisionResultPage,
  expiredResult,
  problemResult,
  WORKSPACE_APPROVALS_HREF,
} from "./tool-approval-ui.ts";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function publicBaseUrl(): string {
  return getConfig().server.public_base_url;
}

export function finalRunCardHref(grant: string, requestPath: string): string {
  const installationId = cockpitInstallationIdFromPath(requestPath);
  const path = installationId ? `/cockpit/i/${installationId}/final-run` : FINAL_RUN_CARD_PATH;
  const target = new URL(path, publicBaseUrl() || "http://localhost");
  target.searchParams.set("grant", grant);
  return publicBaseUrl() ? target.toString() : `${target.pathname}${target.search}`;
}

function servedOverHttps(requestUrl: string): boolean {
  return new URL(publicBaseUrl() || requestUrl).protocol === "https:";
}

const ApprovalGrantQuery = z
  .object({ grant: z.string().default("") })
  .openapi("ApprovalGrantQuery");

const approvalPortalPageRoute = createRoute({
  method: "get",
  path: APPROVAL_PORTAL_PATH,
  tags: ["tool-approvals"],
  summary: "Browser-openable approval portal (single-use grant token)",
  request: { query: ApprovalGrantQuery },
  responses: {
    200: { description: "OK (HTML)", content: { "text/html": { schema: z.string() } } },
    400: {
      description: "Grant invalid/expired (HTML error page)",
      content: { "text/html": { schema: z.string() } },
    },
  },
});

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "same-origin",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
} as const;

interface ApprovalApprover {
  can_allow_egress: boolean;
  user_id: string;
  session_id: string;
  email: string;
  time_zone: string;
}

async function resolveApprovalApprover(
  c: { req: { raw: Request } },
  db: Db,
  tenant_id: string,
): Promise<ApprovalApprover | null> {
  const session = await resolveSession(c.req.raw);
  if (
    session &&
    session.tenant_id === tenant_id &&
    (await sessionIsLive(db, session.session_id, session.tenant_id))
  ) {
    const email = await findActiveApproverEmail(db, tenant_id, session.user_id);
    if (email === null) return null;
    const timeZone = await findWorkspaceTimeZone(db, tenant_id);
    return {
      user_id: session.user_id,
      session_id: session.session_id,
      can_allow_egress: await isEgressAdministrator(db, tenant_id, session.user_id),
      email,
      time_zone: timeZone && isTimeZone(timeZone) ? timeZone : "UTC",
    };
  }

  return null;
}

function taskRunRefusalCopy(refusal: TaskRunApprovalRefusal, locale: string): string {
  if (refusal === "owner_or_admin")
    return locale === "de"
      ? "Nur die Besitzerin der Aufgabe oder ein Administrator kann diese Freigabe erteilen."
      : "Only the owner of the task or an admin can give this approval.";
  return locale === "de"
    ? "Nur die Person, die das angefragt hat, oder ein Administrator kann das entscheiden."
    : "Only the person who asked for this or an admin can decide this.";
}

function deadLinkPage(look: ReturnType<typeof resolvePageLook>, reason: "expired" | "unknown") {
  return decisionResultPage(
    look,
    reason === "expired" ? expiredResult(look) : problemResult(look, "link"),
  );
}

async function answeredPage(db: Db, view: ApprovalPortalView, look: PageLook) {
  const conversationId = await approvalConversationId(
    { tenant_id: view.tenant_id, approval_id: view.approval_id },
    db,
  );
  return decisionResultPage(look, answeredResult(view, look, conversationId));
}

async function applyProposalOnApprove(
  db: Db,
  view: ApprovalPortalView,
  approver_id: string,
  look: PageLook,
): Promise<DecisionResult | null> {
  const words = approvalCopy(look.locale).ruleChange;
  const rules = { href: WORKSPACE_APPROVALS_HREF, label: words.openRules };
  if (!(await isEgressAdministrator(db, view.tenant_id, approver_id)))
    return {
      ...problemResult(look, { title: words.adminOnlyTitle, sentence: words.adminOnly }),
      status: 403,
    };
  const proposal = view.preview?.approval_change;
  if (view.state !== "pending" || !proposal) return null;
  const outcome = await applyApprovalProposal(db, {
    tenant_id: view.tenant_id,
    approval_id: view.approval_id,
    approver_id,
    proposal,
  });
  if (!isRejection(outcome)) return null;
  logger.warn({
    module: "tool_approvals",
    action: "approval.portal.proposal_not_applied",
    msg: "an approved workspace approval proposal could not be applied",
    approval_id: view.approval_id,
    tenant_id: view.tenant_id,
    user_id: approver_id,
    error_code: outcome.code,
  });
  if (outcome.status === 409)
    return {
      ...problemResult(look, { title: words.staleTitle, sentence: words.stale }),
      next: words.staleNext,
      status: 409,
      action: rules,
    };
  return {
    ...problemResult(look, { title: words.invalidTitle, sentence: outcome.message }),
    status: 422,
    action: rules,
  };
}

export function registerToolApprovalRoutes(app: OpenAPIHono<AppEnv>): void {
  app.openapi(approvalPortalPageRoute, async (c) => {
    const db = c.get("db");
    const grant = normalizeApprovalGrant(c.req.valid("query").grant);
    const look = resolvePageLook(c.req.raw.headers);

    const lookup = await lookupApprovalPortalToken(db, grant);
    if (lookup.status !== "found") {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.invalid_grant",
        msg: "approval grant not found or expired — a browser opened a dead link",
        reason: lookup.status,
      });
      const { html, status } = deadLinkPage(look, lookup.status);
      return c.body(html, status, HTML_HEADERS);
    }
    const view = lookup.view;
    if (view.tool === FINAL_RUN_LINK_TOOL)
      return c.redirect(finalRunCardHref(grant, c.req.path), 302);

    if (view.state !== "pending") {
      const { html, status } = await answeredPage(db, view, look);
      return c.body(html, status, HTML_HEADERS);
    }

    const approver = await resolveApprovalApprover(c, db, view.tenant_id);
    if (!approver) {
      return await redirectToSignIn(APPROVAL_PORTAL_PATH, { grant }, publicBaseUrl(), c.req.path);
    }
    const refusal = await taskRunApprovalRefusal(db, {
      tenant_id: view.tenant_id,
      approval_id: view.approval_id,
      user_id: approver.user_id,
    });
    if (refusal) {
      const { html, status } = decisionResultPage(
        look,
        problemResult(look, { sentence: taskRunRefusalCopy(refusal, look.locale) }),
      );
      return c.body(html, status, HTML_HEADERS);
    }

    const csrfToken = await signCsrfToken(deriveSessionSecret(), {
      session_id: approver.session_id,
      grant_sha256: sha256Hex(grant),
    });
    return c.body(
      buildApprovalDecisionHtml(view, grant, approver, csrfToken, look, c.req.path),
      200,
      HTML_HEADERS,
    );
  });

  app.post(APPROVAL_PORTAL_PATH, async (c) => {
    const db = c.get("db");
    const form = await parseFormBody(c.req.raw);
    const grant = normalizeApprovalGrant(form.get("grant") ?? "");
    const submittedDecision = form.get("decision") ?? "";
    const always = submittedDecision === "always";
    const decision = always ? "approve" : submittedDecision;
    const language = z.enum(["de", "en"]).safeParse(form.get("language"));
    const requested = resolvePageLook(c.req.raw.headers);
    const look = language.success ? { ...requested, locale: language.data } : requested;
    const copy = approvalCopy(look.locale);

    if (
      !grant ||
      (decision !== "approve" && decision !== "decline" && !(decision === "" && language.success))
    ) {
      const { html, status } = decisionResultPage(look, problemResult(look, "check"));
      return c.body(html, status, HTML_HEADERS);
    }

    const lookup = await lookupApprovalPortalToken(db, grant);
    if (lookup.status !== "found") {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.invalid_grant_on_submit",
        msg: "approval grant not found or expired at decision time",
        reason: lookup.status,
        decision,
      });
      const { html, status } = deadLinkPage(look, lookup.status);
      return c.body(html, status, HTML_HEADERS);
    }
    const view = lookup.view;
    if (view.tool === FINAL_RUN_LINK_TOOL) {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.final_run_refused",
        msg: "a final-run link was submitted to the approval portal; it is answered only on its card in Cockpit",
        approval_id: view.approval_id,
        tenant_id: view.tenant_id,
      });
      const { html, status } = decisionResultPage(look, problemResult(look, "link"));
      return c.body(html, status, HTML_HEADERS);
    }

    const approver = await resolveApprovalApprover(c, db, view.tenant_id);
    if (!approver) {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.unidentified_submitter",
        msg: "an unidentified browser submitted an approval decision; nothing was decided",
        approval_id: view.approval_id,
        tenant_id: view.tenant_id,
        decision,
      });
      const { html, status } = decisionResultPage(look, problemResult(look, "sign"));
      return c.body(html, status, HTML_HEADERS);
    }
    const granted_by_user_id = approver.user_id;

    const csrf = await verifyCsrfToken(deriveSessionSecret(), form.get("csrf_token") ?? "");
    if (
      !csrf ||
      csrf.session_id !== approver.session_id ||
      csrf.grant_sha256 !== sha256Hex(grant)
    ) {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.csrf_rejected",
        msg: "approval decision rejected: missing or mismatched CSRF token",
        approval_id: view.approval_id,
        tenant_id: view.tenant_id,
        user_id: approver.user_id,
        decision,
      });
      const { html, status } = decisionResultPage(look, problemResult(look, "check"));
      return c.body(html, status, HTML_HEADERS);
    }

    if (decision === "") {
      const remembered = {
        ...HTML_HEADERS,
        "set-cookie": localeCookie(look.locale, servedOverHttps(c.req.url)),
      };
      if (view.state !== "pending") {
        const { html, status } = await answeredPage(db, view, look);
        return c.body(html, status, remembered);
      }
      return c.body(
        buildApprovalDecisionHtml(
          view,
          grant,
          approver,
          form.get("csrf_token") ?? "",
          look,
          c.req.path,
        ),
        200,
        remembered,
      );
    }

    const refusal = await taskRunApprovalRefusal(db, {
      tenant_id: view.tenant_id,
      approval_id: view.approval_id,
      user_id: granted_by_user_id,
    });
    if (refusal) {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.task_run_approver_refused",
        msg: "a person who may not decide this approval tried to decide it",
        refusal,
        approval_id: view.approval_id,
        tenant_id: view.tenant_id,
        user_id: granted_by_user_id,
        decision,
      });
      const { html, status } = decisionResultPage(
        look,
        problemResult(look, { sentence: taskRunRefusalCopy(refusal, look.locale) }),
      );
      return c.body(html, status, HTML_HEADERS);
    }

    if (decision === "approve" && view.tool === WORKSPACE_APPROVAL_CHANGE_TOOL) {
      const refused = await applyProposalOnApprove(db, view, granted_by_user_id, look);
      if (refused) {
        const { html, status } = decisionResultPage(look, refused);
        return c.body(html, status, HTML_HEADERS);
      }
    }

    const inRunTrace = <T>(work: () => Promise<T>): Promise<T> =>
      inTaskRunApprovalTrace(
        db,
        { tenant_id: view.tenant_id, approval_id: view.approval_id },
        work,
      );
    const decided = {
      db,
      approval_id: view.approval_id,
      tenant_id: view.tenant_id,
      granted_by_user_id,
      via: "portal" as const,
      ...(always ? { egress_session_id: approver.session_id } : {}),
    };
    const result = await inRunTrace(() =>
      decision === "approve" ? grantApproval(decided) : declineApproval(decided),
    );

    if (!result.ok) {
      logger.warn({
        module: "tool_approvals",
        action: "approval.portal.decision_refused",
        msg: "a human decided on an approval that was no longer decidable",
        approval_id: view.approval_id,
        tenant_id: view.tenant_id,
        user_id: granted_by_user_id,
        decision,
        error_code: result.code,
      });
      const { html, status } = decisionResultPage(
        look,
        result.code === "approval_expired" || result.code === "approval_not_found"
          ? expiredResult(look)
          : problemResult(look, {
              title: copy.result.answeredTitle,
              sentence: approvalDenialCopy(result.code, look.locale),
            }),
      );
      return c.body(html, status, HTML_HEADERS);
    }

    const completion = await inRunTrace(() =>
      completeApprovalBackedElicitation(
        {
          tenant_id: view.tenant_id,
          approval_id: view.approval_id,
          decision,
          approver_user_id: granted_by_user_id,
          approver_session_id: approver.session_id,
          resume: (resume) =>
            enqueueApprovalElicitationResume(resume, db, c.get("boss") ?? getBoss()),
        },
        db,
      ),
    );

    logger.info({
      module: "tool_approvals",
      action: decision === "approve" ? "approval.portal.granted" : "approval.portal.declined",
      msg: "a human decided on a tool approval through the portal",
      approval_id: view.approval_id,
      tenant_id: view.tenant_id,
      user_id: granted_by_user_id,
      tool: result.tool,
      surface: result.surface,
      elicitations_matched: completion.matched,
      elicitations_resumed: completion.resumed,
    });

    const conversationId = await approvalConversationId(
      { tenant_id: view.tenant_id, approval_id: view.approval_id },
      db,
    );
    const { html, status } = decisionResultPage(
      look,
      decidedResult(view, look, decision, {
        resumed: completion.resumed > 0,
        conversationId,
        durable: always,
      }),
    );
    return c.body(html, status, HTML_HEADERS);
  });
}
