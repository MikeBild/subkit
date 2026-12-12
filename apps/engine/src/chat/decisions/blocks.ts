import {
  Actions,
  Button,
  type ButtonElement,
  Card,
  type CardChild,
  type CardElement,
  CardText,
  LinkButton,
  type LinkButtonElement,
} from "chat";
import type { SlackDecisionCopy } from "../i18n/slack-decisions.ts";
import { type DecisionKind, decisionActionId } from "./action.ts";

const COCKPIT_PATH = /^\/cockpit[A-Za-z0-9/_.~?=&%:#-]{0,500}$/;

export function safeCockpitPath(value: unknown): string | null {
  return typeof value === "string" && COCKPIT_PATH.test(value) ? value : null;
}

export function absoluteLink(baseUrl: string, path: string | null): string | null {
  if (!path || !baseUrl) return null;
  try {
    const url = new URL(path, baseUrl);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function openButton(copy: SlackDecisionCopy, link: string): LinkButtonElement {
  return LinkButton({ url: link, label: copy.open });
}

export interface PendingDecisionCard {
  copy: SlackDecisionCopy;
  title: string;
  detail: string | null;
  kind: DecisionKind | "task_run" | "workflow";
  subject_id: string;
  decidable: boolean;
  cockpit_path: string | null;
  link: string | null;
}

export function pendingDecisionCard(card: PendingDecisionCard): CardElement {
  const children: CardChild[] = [];
  if (card.detail) children.push(CardText(card.detail, { style: "muted" }));
  if (!card.decidable) children.push(CardText(card.copy.decideInSubkit, { style: "muted" }));
  const elements: (ButtonElement | LinkButtonElement)[] = [];
  if (card.decidable && card.kind === "tool_approval") {
    const value = card.cockpit_path ?? "";
    elements.push(
      Button({
        id: decisionActionId("approve", card.kind, card.subject_id),
        label: card.copy.approve,
        style: "primary",
        value,
      }),
      Button({
        id: decisionActionId("decline", card.kind, card.subject_id),
        label: card.copy.decline,
        style: "danger",
        value,
      }),
    );
  }
  if (card.link) elements.push(openButton(card.copy, card.link));
  if (elements.length > 0) children.push(Actions(elements));
  return Card({ title: card.title, children });
}

export type DecisionOutcome =
  | { state: "approved" | "declined"; slack_user_id: string; actor_name: string; at: Date }
  | { state: "already_approved"; by: string | null }
  | { state: "already_declined" | "already_used" | "expired" | "not_found" };

function slackDate(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function escapeMrkdwn(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function outcomeLine(copy: SlackDecisionCopy, outcome: DecisionOutcome): string {
  switch (outcome.state) {
    case "approved":
    case "declined": {
      const who = `<@${outcome.slack_user_id}> (${escapeMrkdwn(outcome.actor_name)})`;
      return outcome.state === "approved"
        ? copy.approvedBy(who, slackDate(outcome.at))
        : copy.declinedBy(who, slackDate(outcome.at));
    }
    case "already_approved":
      return copy.alreadyApproved(outcome.by);
    case "already_declined":
      return copy.alreadyDeclined;
    case "already_used":
      return copy.alreadyUsed;
    case "expired":
      return copy.expired;
    case "not_found":
      return copy.notFound;
  }
}

export interface DecidedCard {
  copy: SlackDecisionCopy;
  header: string | null;
  outcome: DecisionOutcome;
  link: string | null;
}

export function decidedCard(card: DecidedCard): CardElement {
  return Card({
    title: card.header ?? outcomeLine(card.copy, card.outcome),
    children: [
      CardText(outcomeLine(card.copy, card.outcome), { style: "muted" }),
      ...(card.link ? [Actions([openButton(card.copy, card.link)])] : []),
    ],
  });
}

export function noticeCard(p: {
  copy: SlackDecisionCopy;
  text: string;
  link: string | null;
  link_account_url?: string | null;
}): CardElement {
  const elements: LinkButtonElement[] = [];
  if (p.link_account_url)
    elements.push(LinkButton({ url: p.link_account_url, label: p.copy.link }));
  if (p.link) elements.push(openButton(p.copy, p.link));
  return Card({
    children: [CardText(p.text), ...(elements.length > 0 ? [Actions(elements)] : [])],
  });
}

export function headerFromMessage(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const blocks = "blocks" in message ? message.blocks : undefined;
  if (!Array.isArray(blocks)) return null;
  const first: unknown = blocks[0];
  if (!first || typeof first !== "object" || !("text" in first)) return null;
  const header = first.text;
  if (header && typeof header === "object" && "text" in header && typeof header.text === "string")
    return header.text.replace(/^\*|\*$/g, "").slice(0, 200);
  return null;
}
