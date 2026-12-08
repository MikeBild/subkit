import {
  Actions,
  Button,
  type ButtonElement,
  Card,
  type CardChild,
  type CardElement,
  CardText,
  Field,
  Fields,
  LinkButton,
  type LinkButtonElement,
  Table,
} from "chat";
import { cardFallback, type FallbackLevel, type MessagingChannel } from "../cards/fallback.ts";
import {
  type AnyCardAction,
  assertNever,
  CARD_ACTIONS,
  type Card as CatalogCard,
  finalRunActs,
} from "../cards/kinds.ts";
import { type CardLabels, finalRunLine } from "../cards/labels.ts";
import type { FlowStep, TableData } from "../catalog/values.ts";
import type { Result } from "../protocol/parse.ts";
import { resultChildren } from "./result-card.ts";
import { vaultChildren } from "./vault-card.ts";
import { chartChildren, dashboardChildren } from "./viz-card.ts";

const ACTION_PREFIX = "sk.";

export interface ChannelAction {
  readonly ref: string;
  readonly action: AnyCardAction;
  readonly option?: number;
}

export function encodeChannelAction(
  ref: string,
  action: AnyCardAction,
  option?: number,
): { id: string; value: string } {
  return { id: `${ACTION_PREFIX}${action}${option === undefined ? "" : `.${option}`}`, value: ref };
}

const ALL_ACTIONS: ReadonlySet<string> = new Set(Object.values(CARD_ACTIONS).flat());
const isAction = (name: string): name is AnyCardAction => ALL_ACTIONS.has(name);

export function decodeChannelAction(
  actionId: string,
  value: string | undefined,
): Result<ChannelAction, string> {
  const match = /^sk\.([a-z_]{1,16})(?:\.(\d{1,2}))?$/.exec(actionId);
  if (!match?.[1]) return { ok: false, error: "not a catalog action" };
  const action = match[1];
  if (!isAction(action)) return { ok: false, error: `unknown action ${action}` };
  const ref = value ?? "";
  if (!/^[A-Za-z0-9_-]{1,12}$/.test(ref)) return { ok: false, error: "bad action value" };
  return {
    ok: true,
    value: match[2] === undefined ? { ref, action } : { ref, action, option: Number(match[2]) },
  };
}

const button = (
  card: CatalogCard,
  action: AnyCardAction,
  label: string,
  style: "primary" | "danger" | "default" = "default",
  option?: number,
): ButtonElement => Button({ ...encodeChannelAction(card.ref, action, option), label, style });

const tableOf = (table: TableData) =>
  Table({
    headers: table.columns.map((column) => column.label),
    rows: table.rows.map((row) => table.columns.map((column) => String(row[column.key] ?? ""))),
    align: table.columns.map((column) => column.align ?? "left"),
    ...(table.caption ? { caption: table.caption } : {}),
  });

const flowText = (steps: readonly FlowStep[], labels: CardLabels) =>
  steps
    .map(
      (step) =>
        `${labels.role[step.role]}: ${step.label}${step.status ? ` (${labels.step[step.status]})` : ""}`,
    )
    .join("\n");

const fields = (facts: readonly { label: string; value: string }[]): CardChild[] =>
  facts.length > 0
    ? [Fields(facts.map((fact) => Field({ label: fact.label, value: fact.value })))]
    : [];

function linkOut(card: CatalogCard, labels: CardLabels): LinkButtonElement[] {
  return card.link ? [LinkButton({ url: card.link, label: labels.openInCockpit })] : [];
}

function actionsBlock(items: readonly (ButtonElement | LinkButtonElement)[]): CardChild[] {
  return items.length > 0 ? [Actions([...items])] : [];
}

function interactive(card: CatalogCard, labels: CardLabels, level: FallbackLevel): CardChild[] {
  const a = labels.actions;
  switch (card.kind) {
    case "choice":
      return [
        ...(level === "native"
          ? card.options.flatMap((option) =>
              option.description ? [CardText(`${option.label}: ${option.description}`)] : [],
            )
          : []),
        ...actionsBlock([
          ...card.options.map((option, index) =>
            button(card, "choose", option.label, index === 0 ? "primary" : "default", index),
          ),
          button(card, card.escape, a[card.escape]),
        ]),
      ];
    case "preview":
      return [
        CardText(flowText(card.steps, labels), { style: "muted" }),
        ...(card.sample ? [tableOf(card.sample)] : []),
        ...(card.verdict
          ? [CardText(card.verdict.text, { style: card.verdict.ok ? "plain" : "bold" })]
          : []),
        ...actionsBlock([
          button(card, "looks_good", a.looks_good, "primary"),
          button(card, "rephrase", a.rephrase),
        ]),
      ];
    case "result":
      return [
        CardText(labels.outcome[card.outcome], { style: "bold" }),
        CardText(card.summary),
        ...fields(card.facts ?? []),
        ...(card.table ? [tableOf(card.table)] : []),
        ...(card.chart ? chartChildren(card.chart, labels) : []),
        ...(card.report ? dashboardChildren(card.report, labels) : []),
        ...(card.result ? resultChildren(card.result, labels) : []),
        ...(card.vault ? vaultChildren(card.vault, labels) : []),
        ...actionsBlock([
          ...(card.outcome === "success" ? [] : [button(card, "report", a.report)]),
          ...linkOut(card, labels),
        ]),
      ];
    case "explain":
      return [
        CardText(card.markdown),
        ...fields(card.facts ?? []),
        ...actionsBlock([button(card, "ok", a.ok)]),
      ];
    case "support":
      return [
        CardText(labels.delivery[card.delivery], { style: "muted" }),
        CardText(card.problem),
        ...fields(card.context),
        CardText(labels.attachments(card.attachments), { style: "muted" }),
        ...actionsBlock([
          button(card, "send", a.send, "primary"),
          ...(card.link ? [LinkButton({ url: card.link, label: a.edit })] : []),
          button(card, "not_now", a.not_now),
        ]),
      ];
    case "final-run":
      return [...readOnly(card, labels), ...actionsBlock(linkOut(card, labels))];
    case "status":
    case "multi":
    case "form":
    case "secret-once":
      return readOnly(card, labels);
    default:
      return assertNever(card);
  }
}

function finalRunChildren(
  card: Extract<CatalogCard, { kind: "final-run" }>,
  labels: CardLabels,
): CardChild[] {
  return [
    CardText(card.summary),
    ...fields(
      card.effects.map((effect) => ({
        label: labels.effect[effect.kind],
        value: effect.target ? `${effect.label} · ${effect.target}` : effect.label,
      })),
    ),
    ...(card.steps ? [CardText(flowText(card.steps, labels), { style: "muted" })] : []),
    CardText(finalRunLine(card, labels), { style: "bold" }),
    ...(card.state === "open" && finalRunActs(card.phase)
      ? [CardText(labels.finalRun.typed, { style: "muted" })]
      : []),
  ];
}

function readOnly(card: CatalogCard, labels: CardLabels): CardChild[] {
  switch (card.kind) {
    case "status":
      return [
        CardText(labels.phase[card.phase], { style: "bold" }),
        CardText(flowText(card.steps, labels)),
      ];
    case "preview":
      return [
        CardText(flowText(card.steps, labels)),
        ...(card.sample ? [tableOf(card.sample)] : []),
        ...(card.verdict ? [CardText(card.verdict.text)] : []),
      ];
    case "result":
      return [
        CardText(labels.outcome[card.outcome], { style: "bold" }),
        CardText(card.summary),
        ...fields(card.facts ?? []),
        ...(card.table ? [tableOf(card.table)] : []),
        ...(card.chart ? chartChildren(card.chart, labels) : []),
        ...(card.report ? dashboardChildren(card.report, labels) : []),
        ...(card.result ? resultChildren(card.result, labels) : []),
        ...(card.vault ? vaultChildren(card.vault, labels) : []),
      ];
    case "explain":
      return [CardText(card.markdown), ...fields(card.facts ?? [])];
    case "final-run":
      return finalRunChildren(card, labels);
    case "choice":
    case "multi":
    case "form":
    case "secret-once":
    case "support":
      return [];
    default:
      return assertNever(card);
  }
}

export interface LinkCardInput {
  readonly title: string;
  readonly body?: string | undefined;
  readonly link?: string | undefined;
  readonly state: CatalogCard["state"];
}

export function toLinkCard(input: LinkCardInput, labels: CardLabels): CardElement {
  const subtitle = input.state === "open" ? undefined : labels.state[input.state];
  return Card({
    title: input.title,
    ...(subtitle ? { subtitle } : {}),
    children: [
      ...(input.body ? [CardText(input.body)] : []),
      ...(input.state === "open" ? [] : [CardText(labels.closed, { style: "muted" })]),
      ...(input.link
        ? [Actions([LinkButton({ url: input.link, label: labels.openInCockpit })])]
        : []),
    ],
  });
}

export function toChatSdkCard(
  card: CatalogCard,
  channel: MessagingChannel,
  labels: CardLabels,
): CardElement {
  const level = cardFallback(card.kind, channel);
  const head: CardChild[] = card.body ? [CardText(card.body)] : [];
  const subtitle = card.state === "open" ? undefined : labels.state[card.state];
  const frame = (children: CardChild[]) =>
    Card({
      title: card.title,
      ...(subtitle ? { subtitle } : {}),
      children: [...head, ...children],
    });

  if (card.state !== "open")
    return frame([...readOnly(card, labels), CardText(labels.closed, { style: "muted" })]);
  switch (level) {
    case "native":
    case "reduced":
      return frame(interactive(card, labels, level));
    case "text":
      return frame([...readOnly(card, labels), ...actionsBlock(linkOut(card, labels))]);
    case "link":
      return frame(actionsBlock(linkOut(card, labels)));
    default:
      return assertNever(level);
  }
}
