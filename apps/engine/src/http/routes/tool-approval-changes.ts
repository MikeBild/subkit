import { scrubString } from "../../logging/index.ts";
import type { ApprovalChangePreview } from "../../tools/index.ts";
import type { AuthorityChange, BoundaryGrowth } from "../../workflows/public/authority-change.ts";
import { fill } from "../i18n/fill.ts";
import { escapeHtml } from "./oauth/shared.ts";
import type { approvalCopy } from "./tool-approval-copy.ts";

export function visible(value: string): string {
  return escapeHtml(scrubString(value));
}

export function approvalDisplayTarget(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (!["https:", "http:", "s3:", "sftp:", "postgres:", "postgresql:"].includes(url.protocol))
      return null;
    const origin = ["s3:", "sftp:", "postgres:", "postgresql:"].includes(url.protocol)
      ? `${url.protocol}//${url.host}`
      : url.origin;
    return scrubString(`${origin}${url.pathname}`);
  } catch {
    return null;
  }
}

export type ApprovalCopy = ReturnType<typeof approvalCopy>;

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

export function authorityChangeSection(change: AuthorityChange, copy: ApprovalCopy): string {
  const environment = change.environment === "prod" ? copy.prod : copy.dev;
  const intro = fill(copy.changesGrown, { version: String(change.version), environment });
  return `<section class="stack" aria-labelledby="changes-title" data-testid="authority-change"><h2 id="changes-title">${copy.changes}</h2><p>${escapeHtml(intro)}</p><ul class="plain stack">${change.growth
    .map((entry) => `<li class="mono">${visible(growthLine(entry, copy))}</li>`)
    .join("")}</ul></section>`;
}

type RuleRow = Extract<ApprovalChangePreview["change"]["changes"][number], { rule_id: string }>;

function ruleLabel(row: RuleRow, proposal: ApprovalChangePreview, copy: ApprovalCopy): string {
  const words = copy.ruleChange;
  const target =
    row.area === "workspace"
      ? copy.workspaceWide
      : row.connector_id
        ? (proposal.labels[row.rule_id] ?? row.rule_id).replace(
            /^(?:Data for AI clients: rule|Rule) for /,
            "",
          )
        : `${fill(words.allOfKind, { kind: row.area })}${row.operation ? ` · ${row.operation}` : ""}`;
  return row.class === "egress" ? `${words.dataForClients} · ${target}` : target;
}

function classLabel(id: string, copy: ApprovalCopy): string {
  const labels: Readonly<Record<string, string>> = copy.approvalClasses;
  return Object.hasOwn(labels, id) ? (labels[id] ?? id) : id;
}

export function approvalChangeSection(proposal: ApprovalChangePreview, copy: ApprovalCopy): string {
  const words = copy.ruleChange;
  const rows = proposal.change.changes.map((row) => {
    const label = "rule_id" in row ? ruleLabel(row, proposal, copy) : classLabel(row.class, copy);
    return `<li data-testid="rule-change-row"><span>${escapeHtml(label)}</span>: <span class="mono">${escapeHtml(words.modes[row.from])}</span> → <span class="mono strong">${escapeHtml(words.modes[row.to])}</span></li>`;
  });
  const list = rows.length
    ? `<ul class="plain stack">${rows.join("")}</ul>`
    : `<p class="muted">${escapeHtml(words.noChange)}</p>`;
  return `<section class="stack" aria-labelledby="rule-change-title" data-testid="rule-change"><h2 id="rule-change-title">${escapeHtml(words.rows)}</h2>${list}<dl class="facts"><dt>${escapeHtml(words.proposedBy)}</dt><dd>${escapeHtml(proposal.proposed_by.label)}</dd><dt>${escapeHtml(words.via)}</dt><dd>${escapeHtml(words.surfaces[proposal.proposed_via])}</dd></dl></section>`;
}
