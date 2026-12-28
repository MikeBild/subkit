import {
  APPROVAL_CLASSES_SETTING_URL,
  isSwitchableApprovalClass,
} from "@shared/approval-classes.ts";
import { scrubString } from "../../logging/index.ts";
import {
  APPROVAL_CLAIM_WINDOW_MS,
  APPROVAL_PORTAL_PATH,
  type ApprovalAction,
  type ApprovalActionTarget,
  type ApprovalChangePreview,
  type ApprovalPortalView,
  type ApprovalSubject,
  isExternalRequestTool,
} from "../../tools/index.ts";
import type { AuthorityChange, BoundaryGrowth } from "../../workflows/public/authority-change.ts";
import { escapeHtml } from "./oauth/shared.ts";
import { cockpitLink, type PageLook, pageActions, pageHead, renderSinglePage } from "./oauth/ui.ts";
import { approvalCopy } from "./tool-approval-copy.ts";

/**
 * Fills `{placeholder}`s in one pass. A callback inserts each value literally, so `$$`, `$&`,
 * `` $` ``, `$'` or a `{placeholder}` inside a value reach the page exactly as given.
 */
function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, key: string) =>
    Object.hasOwn(values, key) ? (values[key] as string) : placeholder,
  );
}

function visible(value: string): string {
  return escapeHtml(scrubString(value));
}

export function approvalDisplayTarget(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["https:", "http:", "s3:", "postgres:", "postgresql:"].includes(url.protocol)) return null;
    const origin = ["s3:", "postgres:", "postgresql:"].includes(url.protocol)
      ? `${url.protocol}//${url.host}`
      : url.origin;
    return scrubString(`${origin}${url.pathname}`);
  } catch {
    return null;
  }
}

type ApprovalCopy = ReturnType<typeof approvalCopy>;

function growthLine(entry: BoundaryGrowth, copy: ApprovalCopy): string {
  const address = entry.kind === "new_target" ? approvalDisplayTarget(entry.target) : null;
  if (address) {
    const detail = [entry.connector_name, copy.growthEffect[entry.effect]].filter(Boolean);
    return `${fill(copy.growth.new_target, { name: address })} (${detail.join(", ")})`;
  }
  const name =
    entry.item ??
    entry.connector_name ??
    (entry.target ? (approvalDisplayTarget(entry.target) ?? entry.target) : null) ??
    entry.connector_id ??
    copy.unspecified;
  return `${fill(copy.growth[entry.kind], { name })} (${copy.growthEffect[entry.effect]})`;
}

function authorityChangeSection(change: AuthorityChange, copy: ApprovalCopy): string {
  const environment = change.environment === "prod" ? copy.prod : copy.dev;
  const intro = fill(copy.changesGrown, { version: String(change.version), environment });
  return `<section class="stack" aria-labelledby="changes-title" data-testid="authority-change"><h2 id="changes-title">${copy.changes}</h2><p>${escapeHtml(intro)}</p><ul class="plain stack">${change.growth
    .map((entry) => `<li class="mono">${visible(growthLine(entry, copy))}</li>`)
    .join("")}</ul></section>`;
}

type RequestKind = "read" | "write" | "delete";

function requestKind(method: string | null): RequestKind | null {
  const verb = method?.toUpperCase();
  if (verb === "GET" || verb === "HEAD") return "read";
  if (verb === "POST" || verb === "PUT" || verb === "PATCH") return "write";
  if (verb === "DELETE") return "delete";
  return null;
}

function requestHost(url: string | null): string | null {
  if (!url) return null;
  try {
    return scrubString(new URL(url).host) || null;
  } catch {
    return null;
  }
}

export function requestPlace(view: ApprovalPortalView, url: string | null): string | null {
  const target = view.preview?.action?.target;
  const name = target?.kind === "connector" ? (target.name ?? target.slug) : null;
  return name ? scrubString(name) : requestHost(url);
}

function plainRequest(
  method: string | null,
  place: string | null,
  phrases: Record<RequestKind, string>,
): string | null {
  const kind = requestKind(method);
  return kind && place ? fill(phrases[kind], { target: place }) : null;
}

export const WORKSPACE_APPROVALS_HREF = "/cockpit/settings?area=rules";
export const ASK_FIRST_HREF = "/cockpit/settings?area=rules";
export const APPROVAL_CLASSES_HREF = APPROVAL_CLASSES_SETTING_URL;

export function approvalReason(
  tool: string,
  action: ApprovalAction,
  copy: ApprovalCopy,
): { text: string; link: { href: string; label: string } | null } {
  const workspace = { href: WORKSPACE_APPROVALS_HREF, label: copy.openWorkspaceApprovals };
  const kind = action.approval_class;
  if (kind && !isSwitchableApprovalClass(kind))
    return {
      text: fill(copy.reasonClassFixed, { kind: copy.approvalClasses[kind] }),
      link: null,
    };
  if (action.confirmation_reason?.class === "egress")
    return {
      text: copy.reasonEgress,
      link: {
        href: `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(action.confirmation_reason.rule_id)}`,
        label: copy.openWorkspaceApprovals,
      },
    };
  if (action.confirmation_reason?.class === "run")
    return {
      text: action.reason === "held_writes" ? copy.reasonHeldWrites : copy.reasonRun,
      link: {
        href: `/cockpit/settings?area=rules&rule_id=${encodeURIComponent(action.confirmation_reason.rule_id)}`,
        label: copy.openRunRule,
      },
    };
  switch (action.reason) {
    case "ask_before_writing":
      return {
        text: copy.reasonAskFirst,
        link: { href: ASK_FIRST_HREF, label: copy.openAskFirst },
      };
    case "workspace_external_rule":
      return { text: copy.reasonWorkspaceRule, link: workspace };
    case "write_gate":
      if (kind)
        return {
          text: fill(copy.reasonClassAsk, { kind: copy.approvalClasses[kind] }),
          link: { href: APPROVAL_CLASSES_HREF, label: copy.openClassSetting },
        };
      return isExternalRequestTool(tool)
        ? { text: copy.reasonExternalDefault, link: workspace }
        : { text: copy.reasonWriteGate, link: null };
    case "computed_from_input":
      return { text: copy.reasonInput, link: null };
    case "inline_credential":
      return { text: copy.reasonCredential, link: null };
    case "conversation_override":
      return { text: copy.reasonOverride, link: null };
    case "held_writes":
      return { text: copy.reasonHeldWrites, link: null };
    default:
      return { text: copy.whyHelp, link: null };
  }
}

export function approvalTargetLabel(target: ApprovalActionTarget): string {
  const name = target.name ? scrubString(target.name) : null;
  const slug = target.slug ? scrubString(target.slug) : null;
  if (name && slug && name !== slug) return `${name} (${slug})`;
  return name ?? slug ?? target.id ?? "";
}

function environmentLabel(view: ApprovalPortalView, copy: ApprovalCopy): string {
  const action = view.preview?.action;
  const mode =
    view.preview?.direct_connector?.target.environment ??
    view.execution_mode ??
    action?.target?.environment ??
    null;
  if (mode === "dev") return copy.dev;
  if (mode === "prod") return copy.prod;
  return action && !action.environment_bound ? copy.workspaceWide : copy.unspecified;
}

function actionTitle(tool: string, action: ApprovalAction, copy: ApprovalCopy): string {
  const target = action.target ? approvalTargetLabel(action.target) : "";
  return target
    ? fill(copy.titleForToolTarget, { tool: scrubString(tool), target })
    : fill(copy.titleForTool, { tool: scrubString(tool) });
}

const subjectLabel = (subject: ApprovalSubject): string =>
  scrubString(subject.current_name ?? subject.current_slug ?? subject.resource_id);

const subjectFacts = (subject: ApprovalSubject, copy: ApprovalCopy) => {
  const changeLabels: Record<ApprovalSubject["changes"][number]["field"], string> = {
    name: copy.proposedName,
    slug: copy.proposedSlug,
    description: copy.proposedDescription,
    lifecycle: copy.proposedLifecycle,
  };
  const target =
    subject.current_name && subject.current_slug
      ? `${scrubString(subject.current_name)} (${scrubString(subject.current_slug)})`
      : subjectLabel(subject);
  return [
    [copy.workflow, target] as const,
    ...subject.changes.map(
      (change) =>
        [changeLabels[change.field], change.to ? scrubString(change.to) : copy.cleared] as const,
    ),
  ];
};

const subjectTitle = (subject: ApprovalSubject, copy: ApprovalCopy): string =>
  fill(
    subject.changes.some((change) => change.field === "name" || change.field === "slug")
      ? copy.titleForRename
      : copy.titleForWorkflowChange,
    { workflow: subjectLabel(subject) },
  );

function portalPage(look: PageLook, body: string, opts: { wide?: boolean; footer?: string } = {}) {
  return renderSinglePage({
    look,
    surface: "auth",
    body,
    attributes: ' data-approval-product="subkit"',
    ...opts,
  });
}

export type DecisionResultKind = "allowed" | "declined" | "expired" | "answered" | "problem";

export type DecisionStatus = 200 | 400 | 403 | 409 | 422;

export interface DecisionResult {
  kind: DecisionResultKind;
  title: string;
  sentence: string;
  next: string;
  status?: DecisionStatus;
  action?: { readonly href: string; readonly label: string };
  conversationId?: string | null;
  executionId?: string | null;
}

const RESULT_ICONS: Record<DecisionResultKind, { tone: string; path: string }> = {
  allowed: { tone: "success", path: '<path d="M20 6 9 17l-5-5"/>' },
  declined: { tone: "neutral", path: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>' },
  expired: {
    tone: "warning",
    path: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  },
  answered: {
    tone: "info",
    path: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  },
  problem: {
    tone: "neutral",
    path: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  },
};

const RESULT_STYLES = `
.result{display:grid;justify-items:center;gap:8px;padding:8px 0 4px;text-align:center;min-width:0}
.result-icon{display:grid;place-items:center;width:56px;height:56px;margin-bottom:8px;border-radius:999px;background:var(--muted);color:var(--muted-foreground)}
.result-icon svg{width:28px;height:28px}
.result-icon.success{background:color-mix(in srgb,var(--success) 14%,transparent);color:var(--success)}
.result-icon.warning{background:color-mix(in srgb,var(--warning) 16%,transparent);color:var(--warning)}
.result-icon.info{background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent)}
.result-what{font-size:16px;line-height:24px;font-weight:500;overflow-wrap:anywhere}
.result-actions{display:grid;gap:12px;justify-items:stretch}.result-actions .link{justify-self:center}
`;

const MAX_LABEL = 40;

function shortLabel(value: string): string {
  return value.length > MAX_LABEL ? `${value.slice(0, MAX_LABEL - 1)}…` : value;
}

const shortLabelOrNull = (value: string | null): string | null =>
  value ? shortLabel(value) : null;

export function decisionSubject(view: ApprovalPortalView, copy: ApprovalCopy): string {
  const result = copy.result;
  const direct = view.preview?.direct_connector;
  const reviews = direct
    ? [direct.review]
    : (view.preview?.prepared_workflow?.request_reviews ?? []);
  const bound = reviews.length > 0 ? reviews : (view.preview?.would_write ?? []);
  if (bound.length > 1) return fill(result.whatRequests, { count: String(bound.length) });
  const first = bound[0];
  const plain = first
    ? plainRequest(first.method, shortLabelOrNull(requestPlace(view, first.url)), {
        read: result.whatRead,
        write: result.whatWrite,
        delete: result.whatDelete,
      })
    : null;
  if (plain) return plain;
  const target = first ? approvalDisplayTarget(first.url) : null;
  if (first && target)
    return fill(result.whatTarget, {
      operation: scrubString(first.method ?? copy.unspecified),
      target: shortLabel(target),
    });
  const subject = view.preview?.subject;
  if (subject) {
    const rename = subject.changes.some(
      (change) => change.field === "name" || change.field === "slug",
    );
    return fill(rename ? result.whatRename : result.whatChange, {
      workflow: shortLabel(subjectLabel(subject)),
    });
  }
  const tool = shortLabel(scrubString(view.tool));
  const actionTarget = view.preview?.action?.target;
  if (actionTarget)
    return fill(result.whatToolTarget, {
      tool,
      target: shortLabel(approvalTargetLabel(actionTarget)),
    });
  return fill(result.whatTool, { tool });
}

function resultIcon(kind: DecisionResultKind): string {
  const icon = RESULT_ICONS[kind];
  return `<span class="result-icon ${icon.tone}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">${icon.path}</svg></span>`;
}

export function decisionResultPage(
  look: PageLook,
  result: DecisionResult,
): { html: string; status: DecisionStatus } {
  const copy = approvalCopy(look.locale).result;
  const primary = result.conversationId
    ? `<a class="button primary" href="/cockpit/chat/${encodeURIComponent(result.conversationId)}" data-testid="decision-chat-link">${escapeHtml(copy.toChat)}</a>`
    : cockpitLink(look.locale);
  const run = result.executionId
    ? `<a class="link" href="/cockpit/runs/${encodeURIComponent(result.executionId)}" data-testid="decision-run-link">${escapeHtml(copy.viewRun)}</a>`
    : "";
  const role = result.kind === "problem" ? "alert" : "status";
  const action = result.action
    ? `<a class="button outline" href="${escapeHtml(result.action.href)}" data-testid="decision-action">${escapeHtml(result.action.label)}</a>`
    : "";
  return {
    status: result.status ?? 200,
    html: renderSinglePage({
      look,
      surface: "auth",
      attributes: ' data-approval-product="subkit"',
      styles: RESULT_STYLES,
      body: `<div class="result" role="${role}" data-testid="decision-result" data-result-kind="${result.kind}">${resultIcon(result.kind)}<h1 data-sk-slot="auth-heading">${escapeHtml(result.title)}</h1><p class="result-what" data-testid="decision-sentence">${escapeHtml(result.sentence)}</p><p class="muted" data-testid="decision-next">${escapeHtml(result.next)}</p></div><div class="result-actions" data-sk-slot="failure-actions">${action}${primary}${run}</div>`,
    }),
  };
}

export function decidedResult(
  view: ApprovalPortalView,
  look: PageLook,
  decision: "approve" | "decline",
  opts: { resumed: boolean; conversationId?: string | null; durable?: boolean },
): DecisionResult {
  const copy = approvalCopy(look.locale);
  const what = decisionSubject(view, copy);
  const allowed = decision === "approve";
  return {
    kind: allowed ? "allowed" : "declined",
    title: allowed ? copy.result.allowedTitle : copy.result.declinedTitle,
    sentence:
      opts.durable && allowed
        ? copy.durableSaved
        : fill(allowed ? copy.result.allowed : copy.result.declined, { what }),
    next: opts.resumed && allowed ? copy.result.continues : copy.result.close,
    conversationId: opts.conversationId ?? null,
  };
}

export function answeredResult(
  view: ApprovalPortalView,
  look: PageLook,
  conversationId: string | null = null,
): DecisionResult {
  const result = approvalCopy(look.locale).result;
  const sentence =
    view.state === "declined"
      ? result.answeredDeclined
      : view.state === "consumed"
        ? result.answeredUsed
        : result.answeredGranted;
  return {
    kind: "answered",
    title: result.answeredTitle,
    sentence,
    next: result.close,
    conversationId,
    executionId: view.execution_id ?? null,
  };
}

export function expiredResult(look: PageLook): DecisionResult {
  const result = approvalCopy(look.locale).result;
  return {
    kind: "expired",
    title: result.expiredTitle,
    sentence: result.expired,
    next: result.newLink,
    status: 400,
  };
}

export type ProblemKind = "link" | "sign" | "check";

export function problemResult(
  look: PageLook,
  problem: ProblemKind | { title?: string; sentence: string },
): DecisionResult {
  const result = approvalCopy(look.locale).result;
  if (typeof problem === "object")
    return {
      kind: "problem",
      title: problem.title ?? result.refusedTitle,
      sentence: problem.sentence,
      next: result.nothingChanged,
      status: 400,
    };
  const title = { link: result.linkTitle, sign: result.signTitle, check: result.checkTitle }[
    problem
  ];
  return {
    kind: "problem",
    title,
    sentence: result[problem],
    next: result.nothingDecided,
    status: 400,
  };
}

export function approvalChangeSection(proposal: ApprovalChangePreview, copy: ApprovalCopy): string {
  const words = copy.ruleChange;
  const rows = proposal.change.changes.map((row) => {
    const key = "rule_id" in row ? row.rule_id : row.class;
    const label = proposal.labels[key] ?? key;
    return `<li data-testid="rule-change-row"><span>${escapeHtml(label)}</span>: <span class="mono">${escapeHtml(words.modes[row.from])}</span> → <span class="mono strong">${escapeHtml(words.modes[row.to])}</span></li>`;
  });
  const list = rows.length
    ? `<ul class="plain stack">${rows.join("")}</ul>`
    : `<p class="muted">${escapeHtml(words.noChange)}</p>`;
  return `<section class="stack" aria-labelledby="rule-change-title" data-testid="rule-change"><h2 id="rule-change-title">${escapeHtml(words.rows)}</h2>${list}<dl class="facts"><dt>${escapeHtml(words.proposedBy)}</dt><dd>${escapeHtml(proposal.proposed_by.label)}</dd><dt>${escapeHtml(words.via)}</dt><dd>${escapeHtml(words.surfaces[proposal.proposed_via])}</dd></dl></section>`;
}

export function buildApprovalDecisionHtml(
  view: ApprovalPortalView,
  grant: string,
  approver: { email: string; user_id?: string; can_allow_egress?: boolean },
  csrfToken: string,
  look: PageLook,
  actionPath = APPROVAL_PORTAL_PATH,
): string {
  const locale = look.locale;
  const copy = approvalCopy(locale);
  const date = new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", {
    dateStyle: "long",
    timeStyle: "long",
    timeZone: "UTC",
  }).format(view.expires_at);
  const environment = environmentLabel(view, copy);
  const action = view.preview?.action;
  const durable =
    approver.can_allow_egress &&
    action?.confirmation_reason?.class === "egress" &&
    action.egress_target;
  const alwaysButton = durable
    ? `<button class="button outline" type="submit" name="decision" value="always">${copy.approveAlways}</button>`
    : "";
  const binding = view.preview?.prepared_workflow;
  const requester = view.requester;
  const requesterLabel = requester
    ? `${requester.label ? `${requester.label} · ` : ""}${requester.kind === "user" ? copy.person : copy.systemAccount}${requester.kind === "user" && requester.id === approver.user_id ? ` · ${copy.ownRequest}` : ""}`
    : copy.unspecified;
  const facts = (rows: (readonly [string, string])[]) =>
    rows
      .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
      .join("");
  const subject = view.preview?.subject;
  const subjectRows = subject ? subjectFacts(subject, copy) : [];
  const bindingFacts = facts([
    [copy.tool, scrubString(view.tool)],
    ...(view.workflow_slug ? [[copy.workflow, scrubString(view.workflow_slug)] as const] : []),
    ...subjectRows,
    ...(binding ? [[copy.version, binding.workflow_version_id] as const] : []),
    [copy.decider, approver.email],
    [copy.scope, copy.once],
    [copy.claim, fill(copy.claimHelp, { minutes: String(APPROVAL_CLAIM_WINDOW_MS / 60_000) })],
  ]);
  const reviews = binding?.request_reviews ?? [];
  const direct = view.preview?.direct_connector;
  const writes = [
    ...reviews,
    ...(direct ? [direct.review] : []),
    ...(view.preview?.would_write ?? []).filter(
      (write) => !direct && !reviews.some((review) => review.step === write.step),
    ),
  ];
  const boundRequests = direct ? [direct.review] : reviews;
  const firstBound = boundRequests[0];
  const boundTarget = firstBound ? approvalDisplayTarget(firstBound.url) : null;
  const plainTitle = firstBound
    ? plainRequest(firstBound.method, requestPlace(view, firstBound.url), {
        read: copy.titleForRead,
        write: copy.titleForWrite,
        delete: copy.titleForDelete,
      })
    : null;
  const title = durable
    ? copy.egressTitle
    : boundRequests.length > 1
      ? fill(copy.titleForRequests, { count: String(boundRequests.length) })
      : plainTitle
        ? plainTitle
        : firstBound && boundTarget
          ? fill(copy.titleForTarget, {
              operation: scrubString(firstBound.method ?? copy.unspecified),
              target: boundTarget,
            })
          : subject
            ? subjectTitle(subject, copy)
            : action
              ? actionTitle(view.tool, action, copy)
              : copy.title;
  const actionRows = action
    ? [
        [copy.action, scrubString(view.tool)] as const,
        ...(action.target && !subject
          ? [
              [
                action.target.kind === "connector" ? copy.connectorTarget : copy.workflow,
                approvalTargetLabel(action.target),
              ] as const,
            ]
          : []),
      ]
    : [];
  const glance = facts([
    ...actionRows,
    ...subjectRows,
    ...(firstBound && boundTarget && boundRequests.length === 1
      ? [
          [
            copy.targetShort,
            `${scrubString(firstBound.method ?? copy.unspecified)} ${boundTarget}`,
          ] as const,
        ]
      : []),
    [copy.environment, environment],
    [copy.requester, scrubString(requesterLabel)],
    [copy.expiry, date],
  ]);
  const effects = writes.length
    ? `<p class="muted">${direct ? copy.directEffectsHelp : copy.effectsHelp}</p><ul class="plain stack">${writes
        .map((write) => {
          const review = reviews.find((candidate) => candidate === write);
          return `<li class="stack"><dl class="facts">
<dt>${copy.step}</dt><dd class="mono">${visible(write.step)}</dd>
<dt>${copy.method}</dt><dd class="mono">${visible(write.method ?? copy.unspecified)}</dd>
<dt>${copy.target}</dt><dd class="mono">${escapeHtml(approvalDisplayTarget(write.url) ?? copy.unspecified)}</dd>
${review ? `<dt>${copy.attempts}</dt><dd>${escapeHtml(fill(copy.attemptsValue, { count: String(review.max_attempts) }))}</dd>` : ""}
</dl>${review ? `<section class="stack"><h3>${copy.requestContent}</h3><p class="muted">${copy.contentHelp}</p>${review.request_review_truncated ? `<p role="note">${copy.contentTruncated}</p>` : ""}${review.opaque_payload_omitted ? `<p role="note">${copy.opaqueContent}</p>` : ""}<pre class="payload">${visible(review.redacted_request_json)}</pre></section>` : binding ? `<p class="muted">${copy.missingReview}</p>` : ""}</li>`;
        })
        .join("")}</ul>`
    : `<p class="muted">${copy.missing}</p>`;
  const reason = action ? approvalReason(view.tool, action, copy) : null;
  const why = reason
    ? `<section class="stack" aria-labelledby="why-title"><h2 id="why-title">${copy.why}</h2><p>${escapeHtml(reason.text)}</p>${reason.link ? `<p><a href="${escapeHtml(reason.link.href)}">${escapeHtml(reason.link.label)}</a></p>` : ""}</section>`
    : "";
  const shownInputs = action?.inputs ?? [];
  const inputs =
    action && (shownInputs.length > 0 || action.omitted_inputs > 0)
      ? `<section class="stack" aria-labelledby="inputs-title"><h2 id="inputs-title">${copy.inputs}</h2>${shownInputs.length > 0 ? `<dl class="facts">${shownInputs.map((input) => `<dt class="mono">${visible(input.key)}</dt><dd class="mono">${visible(input.value)}</dd>`).join("")}</dl>` : ""}${action.omitted_inputs > 0 ? `<p class="muted">${escapeHtml(fill(copy.inputsOmitted, { count: String(action.omitted_inputs) }))}</p>` : ""}</section>`
      : "";
  const hidden = `<input type="hidden" name="grant" value="${escapeHtml(grant)}"><input type="hidden" name="csrf_token" value="${escapeHtml(csrfToken)}">`;
  const proposal = view.preview?.approval_change;
  const authorityChange = action?.authority_change;
  const language = `<form method="POST" action="${escapeHtml(actionPath)}" aria-label="${copy.language}">${hidden}<button class="button ghost" type="submit" name="language" value="de" lang="de" aria-pressed="${locale === "de"}">Deutsch</button><button class="button ghost" type="submit" name="language" value="en" lang="en" aria-pressed="${locale === "en"}">English</button></form>`;
  return portalPage(
    look,
    `${proposal ? `${pageHead({ title: copy.ruleChange.title, slot: "auth-heading", line: copy.ruleChange.intro, chip: { tone: "warning", word: copy.pending } })}${approvalChangeSection(proposal, copy)}` : pageHead({ title, slot: "auth-heading", line: durable ? copy.egressIntro : copy.intro, chip: { tone: "warning", word: copy.pending } })}
<dl class="facts">${glance}</dl>${inputs}${boundRequests.length === 0 && !subject && !action && !proposal ? `<p class="muted">${copy.unknownEffect}</p>` : ""}${why}${authorityChange ? authorityChangeSection(authorityChange, copy) : ""}
<details><summary>${copy.details}</summary><div class="stack">
<p>${copy.contextNote}</p>
<section class="stack" aria-labelledby="boundary-title"><h2 id="boundary-title">${copy.summary}</h2><dl class="facts">${bindingFacts}</dl></section>
<section class="stack" aria-labelledby="effects-title"><h2 id="effects-title">${copy.effects}</h2>${effects}<p class="muted">${reviews.length > 0 ? copy.boundHelp : binding ? copy.versionOnlyHelp : view.preview?.direct_connector ? copy.directBoundHelp : copy.limitations}</p>${reviews.length > 0 ? `<p class="muted">${copy.attemptsHelp}</p>` : ""}</section>
${action ? "" : `<h2>${copy.why}</h2><p>${copy.whyHelp}</p>`}${authorityChange ? "" : `<h2>${copy.changes}</h2><p>${copy.changesHelp}</p>`}<p>${copy.via}: <span class="mono">${visible(view.surface)}</span></p>
<p class="note" role="note"><span class="strong">${copy.outcome}.</span> ${copy.outcomeHelp}</p>
<p>${copy.attribution}</p></div></details>
<p>${copy.signed} <strong>${escapeHtml(approver.email)}</strong>.</p>
<form method="POST" action="${escapeHtml(actionPath)}">${hidden}<input type="hidden" name="language" value="${locale}">${pageActions(`<button class="button outline" type="submit" name="decision" value="decline">${copy.decline}</button><button class="button primary" type="submit" name="decision" value="approve">${copy.approve}</button>${alwaysButton}`)}</form>`,
    { wide: true, footer: language },
  );
}
