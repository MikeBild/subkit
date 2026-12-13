import { type Card, CardSchema, type SUPPORT_DELIVERY } from "@catalog/cards/kinds.ts";
import type { ActRequest, ServerCard } from "./card-flow";

export type SupportDelivery = (typeof SUPPORT_DELIVERY)[number];

export interface CatalogCardLabels {
  readonly support: string;
  readonly status: string;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function cardRef(id: string): string {
  return id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "card";
}

export function supportDelivery(card: ServerCard): SupportDelivery | null {
  if (card.kind === "support") return "draft";
  if (card.kind !== "status") return null;
  switch (card.payload.support_status) {
    case "sent":
      return "sent";
    case "in_progress":
      return "inProgress";
    case "answered":
      return "answered";
    default:
      return null;
  }
}

export interface SupportReportView {
  readonly problem: string;
  readonly context: readonly { label: string; value: string }[];
  readonly diagnostics: string;
  readonly relay: { readonly workflowId: string; readonly ready: boolean } | null;
}

function relayOf(input: unknown): SupportReportView["relay"] {
  const relay = record(record(input).relay);
  const workflowId = text(relay.workflow_id);
  return workflowId && typeof relay.ready === "boolean" ? { workflowId, ready: relay.ready } : null;
}

export function supportReportOf(card: ServerCard): SupportReportView | null {
  const report = record(record(card.input).report);
  const problem = text(report.problem) ?? text(card.payload.problem);
  if (!problem) return null;
  const context = Object.entries(record(report.context)).flatMap(([label, value]) =>
    typeof value === "string" && value ? [{ label, value }] : [],
  );
  const diagnostics = Object.entries(record(report.diagnostics))
    .filter(([, value]) => typeof value === "string")
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join("\n");
  return { problem, context, diagnostics, relay: relayOf(card.input) };
}

function optionsOf(input: Record<string, unknown>) {
  const options = Array.isArray(input.options) ? input.options : [];
  return options.map((option) => {
    const item = record(option);
    return {
      value: String(item.value ?? ""),
      label: String(item.label ?? ""),
      ...(typeof item.description === "string" ? { description: item.description } : {}),
    };
  });
}

function candidate(card: ServerCard, labels: CatalogCardLabels): unknown {
  const base = {
    id: card.id,
    ref: cardRef(card.id),
    state: card.state,
    ...(card.superseded_by ? { supersededBy: card.superseded_by } : {}),
  };
  const input = record(card.input);
  const delivery = supportDelivery(card);
  if (delivery) {
    const report = supportReportOf(card);
    if (!report) return null;
    return {
      ...base,
      kind: "support",
      title: card.kind === "status" ? labels.status : labels.support,
      problem: report.problem,
      context: report.context.slice(0, 10),
      diagnostics: report.diagnostics.slice(0, 2000),
      attachments: 0,
      screenshot: false,
      delivery,
    };
  }
  switch (card.kind) {
    case "choice":
      return {
        ...base,
        kind: "choice",
        title: (card.question ?? "").slice(0, 80),
        options: optionsOf(input),
        escape: "not_now",
      };
    case "multi":
      return {
        ...base,
        kind: "multi",
        title: (card.question ?? "").slice(0, 80),
        options: optionsOf(input),
        ...(typeof input.min === "number" ? { min: input.min } : {}),
        ...(typeof input.max === "number" ? { max: input.max } : {}),
      };
    default:
      return null;
  }
}

export function toCatalogCard(card: ServerCard, labels: CatalogCardLabels): Card | null {
  const parsed = CardSchema.safeParse(candidate(card, labels));
  return parsed.success ? parsed.data : null;
}

export function actFromCatalog(
  card: ServerCard,
  name: string,
  context: Readonly<Record<string, unknown>>,
): ActRequest | null {
  const way = card.kind === "support" ? "dismiss" : "cancel";
  switch (name) {
    case "choose":
      return typeof context.value === "string"
        ? { action: "answer", output: { value: context.value } }
        : null;
    case "submit":
      return Array.isArray(context.values)
        ? { action: "answer", output: { values: context.values } }
        : { action: "answer", output: { ...context } };
    case "send": {
      const problem = text(context.problem);
      return { action: "send", ...(problem ? { output: { problem } } : {}) };
    }
    case "not_now":
    case "rephrase":
      return { action: way };
    default:
      return null;
  }
}
