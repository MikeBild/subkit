import type { Card } from "@catalog/cards/kinds.ts";
import {
  type CatalogCardLabels,
  type SupportDelivery,
  supportDelivery,
  supportReportOf,
  toCatalogCard,
} from "./card-catalog";
import {
  type CardEntry,
  type CardFlow,
  type CardId,
  type ClosedNote,
  cardHeadline,
  cardIdOf,
  closedNote,
  isCardBusy,
} from "./card-flow";
import { textFromPart } from "./labels";
import type { SupportPhase, SupportReply } from "./support";

export interface ClosedCardItem {
  readonly id: CardId;
  readonly headline: string;
  readonly note: ClosedNote;
  readonly catalog: Card | null;
}

export interface ServerSupportItem {
  readonly id: CardId;
  readonly phase: SupportPhase;
  readonly problem: string;
  readonly context: readonly string[];
  readonly lastError: string | null;
  readonly reply: SupportReply | null;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly refused: boolean;
  readonly approvalNeeded: { readonly workflowId: string } | null;
}

export interface CardStack {
  readonly closed: readonly ClosedCardItem[];
  readonly support: readonly ServerSupportItem[];
}

export interface StackMessage {
  readonly id: string;
  readonly role: string;
  readonly created_at: string;
  readonly text: string;
}

const PHASE = {
  draft: "draft",
  queued: "queued",
  sent: "sent",
  inProgress: "inProgress",
  answered: "answered",
  failed: "failed",
} as const satisfies Record<SupportDelivery, SupportPhase>;

function supportItem(
  entry: CardEntry,
  delivery: SupportDelivery,
  messages: readonly StackMessage[],
): ServerSupportItem | null {
  const report = supportReportOf(entry.card);
  if (!report) return null;
  const replyId = entry.card.payload.reply_message_id;
  const reply = typeof replyId === "string" ? messages.find((m) => m.id === replyId) : undefined;
  const errorCode = report.context.find((fact) => fact.label === "error_code")?.value ?? null;
  return {
    id: cardIdOf(entry.card),
    phase: PHASE[delivery],
    problem: report.problem,
    context: report.context
      .filter((fact) => fact.label === "workflow_id" || fact.label === "agent_id")
      .map((fact) => `@${fact.value.slice(0, 8)}`),
    lastError: errorCode,
    reply: reply ? { text: reply.text, at: reply.created_at } : null,
    busy: isCardBusy(entry),
    failed: entry.failure !== null,
    refused: entry.failure?.kind === "refused" && entry.failure.code === "support_relay_refused",
    approvalNeeded:
      report.relay && !report.relay.ready ? { workflowId: report.relay.workflowId } : null,
  };
}

function lastUserAt(messages: readonly StackMessage[]): string | null {
  return messages.reduce<string | null>(
    (found, message) => (message.role === "user" ? message.created_at : found),
    null,
  );
}

function showsClosed(note: ClosedNote): boolean {
  return note.kind !== "fulfilled" || note.typed !== null || note.rule !== null;
}

export function cardStackOf(
  flow: CardFlow,
  messages: readonly StackMessage[],
  labels: CatalogCardLabels,
): CardStack {
  const since = lastUserAt(messages);
  const from = since ? Date.parse(since) : Number.NEGATIVE_INFINITY;
  const entries = Object.values(flow.cards).sort((a, b) =>
    a.card.created_at.localeCompare(b.card.created_at),
  );
  const support: ServerSupportItem[] = [];
  const closed: ClosedCardItem[] = [];
  for (const entry of entries) {
    if (entry.card.kind === "result") continue;
    const delivery = supportDelivery(entry.card);
    const visibleSupport =
      delivery !== null && (entry.card.state === "open" || entry.card.kind === "status");
    if (visibleSupport && delivery) {
      const item = supportItem(entry, delivery, messages);
      if (item) support.push(item);
      continue;
    }
    const note = closedNote(flow, entry);
    if (!note || !showsClosed(note)) continue;
    const confirmedThisTurn =
      note.kind === "fulfilled" &&
      note.typed !== null &&
      entry.typedAt !== null &&
      Date.parse(entry.typedAt) >= from;
    if (Date.parse(entry.card.updated_at) < from && !confirmedThisTurn) continue;
    closed.push({
      id: cardIdOf(entry.card),
      headline: cardHeadline(entry.card),
      note,
      catalog: toCatalogCard(entry.card, labels),
    });
  }
  return { closed, support };
}

export function stackMessagesOf(
  messages: readonly { id: string; role: string; created_at: string; parts: readonly unknown[] }[],
): StackMessage[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    created_at: message.created_at,
    text: message.parts.map(textFromPart).filter(Boolean).join("\n").trim(),
  }));
}
