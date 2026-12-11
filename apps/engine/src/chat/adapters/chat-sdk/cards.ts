import type { MessagingChannel } from "@catalog/cards/fallback.ts";
import type { Card as CatalogCard } from "@catalog/cards/kinds.ts";
import type { CardLabels } from "@catalog/cards/labels.ts";
import { type ChannelLocale, channelLabels } from "@catalog/channels/labels.ts";
import {
  decodeChannelAction,
  toChatSdkCard,
  toLinkCard,
} from "@catalog/channels/to-chat-sdk-card.ts";
import { clipGraphemes } from "@shared/clip-graphemes.ts";
import { FINAL_RUN_CARD_COPY } from "@shared/i18n/final-run-pick.ts";
import {
  Actions,
  Button,
  type CardElement,
  Modal,
  type ModalElement,
  Select,
  SelectOption,
  TextInput,
} from "chat";
import { type CardView, finalRunLinkUrl } from "../../../conversations/public/elicitation.ts";
import type { SlackDecisionCopy } from "../../i18n/slack-decisions.ts";
import {
  APPROVE_ACTION_ID,
  type ApprovalCardOptions,
  buildApprovalCard,
  buildResolvedCard,
  DENY_ACTION_ID,
} from "./approval-card.ts";

export const FORM_ACTION_ID = "sk.form";
export const FORM_MODAL_ID = "sk.form";
const MAX_OPTIONS = 8;
const BUTTON_MAX = 60;
const DESCRIPTION_MAX = 120;

export interface CardRenderContext {
  readonly channel: MessagingChannel;
  readonly locale: ChannelLocale;
  readonly decisions: SlackDecisionCopy;
  readonly ref: string;
  readonly link?: string | undefined;
  readonly modals: boolean;
}

export interface RenderedCard {
  readonly element: CardElement;
  readonly text: string;
}

interface Option {
  readonly value: string;
  readonly label: string;
  readonly description?: string | undefined;
}

interface Field {
  readonly name: string;
  readonly label: string;
  readonly type: string;
  readonly required: boolean;
  readonly placeholder?: string | undefined;
  readonly options: readonly Option[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export function cardOptions(card: CardView): Option[] {
  const raw = record(card.input).options;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const option = record(entry);
    const value = typeof option.value === "string" ? option.value : null;
    if (!value) return [];
    const description = text(option.description);
    return [{ value, label: text(option.label) ?? value, ...(description ? { description } : {}) }];
  });
}

function cardFields(card: CardView): Field[] {
  const raw = record(card.input).fields;
  if (card.kind === "text")
    return [
      { name: "text", label: card.question ?? "", type: "textarea", required: true, options: [] },
    ];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    const field = record(entry);
    const name = text(field.name);
    if (!name) return [];
    const options = Array.isArray(field.options)
      ? field.options.flatMap((o) => {
          const option = record(o);
          const value = text(option.value);
          return value ? [{ value, label: text(option.label) ?? value }] : [];
        })
      : [];
    return [
      {
        name,
        label: text(field.label) ?? name,
        type: text(field.type) ?? "text",
        required: field.required === true,
        placeholder: text(field.placeholder),
        options,
      },
    ];
  });
}

function title(card: CardView): string {
  return clipGraphemes(card.question ?? card.summary ?? card.kind, 80);
}

function body(card: CardView): string | undefined {
  const raw = text(record(card.input).body);
  return raw ? clipGraphemes(raw, 600) : undefined;
}

function approvalOptions(card: CardView, ctx: CardRenderContext): ApprovalCardOptions {
  const description = body(card);
  return {
    title: title(card),
    ...(description ? { description } : {}),
    approveLabel: ctx.decisions.approve,
    denyLabel: ctx.decisions.decline,
  };
}

function choiceCard(card: CardView, ctx: CardRenderContext): CatalogCard | null {
  const options = cardOptions(card);
  if (options.length < 2 || options.length > MAX_OPTIONS) return null;
  const description = body(card);
  return {
    kind: "choice",
    id: card.id,
    ref: ctx.ref,
    title: title(card),
    ...(description ? { body: description } : {}),
    state: card.state,
    ...(ctx.link ? { link: ctx.link } : {}),
    options: options.map((option, index) => ({
      value: `o${index}`,
      label: clipGraphemes(`${index + 1}. ${option.label}`, BUTTON_MAX),
      ...(option.description
        ? { description: clipGraphemes(option.description, DESCRIPTION_MAX) }
        : {}),
    })),
    escape: "not_now",
  };
}

function formEntry(card: CardView, ctx: CardRenderContext, labels: CardLabels): CardElement {
  const description = body(card);
  const link = toLinkCard(
    { title: title(card), body: description, link: ctx.link, state: card.state },
    labels,
  );
  if (card.state !== "open" || !ctx.modals || cardFields(card).length === 0) return link;
  return {
    ...link,
    children: [
      ...link.children.filter((child) => child.type !== "actions"),
      Actions([
        Button({
          id: FORM_ACTION_ID,
          label: labels.actions.edit,
          style: "primary",
          value: ctx.ref,
        }),
      ]),
      ...link.children.filter((child) => child.type === "actions"),
    ],
  };
}

export function renderCard(card: CardView, ctx: CardRenderContext): RenderedCard {
  const labels = channelLabels(ctx.locale);
  const fallback = title(card);
  const finalRunLink = finalRunLinkUrl(card.input);
  if (finalRunLink)
    return {
      element: toLinkCard(
        {
          title: fallback,
          body: FINAL_RUN_CARD_COPY[ctx.locale].linkLine,
          link: card.state === "open" ? finalRunLink : ctx.link,
          state: card.state,
        },
        labels,
      ),
      text: `${fallback} ${finalRunLink}`,
    };
  if (card.kind === "confirm") {
    const options = approvalOptions(card, ctx);
    const element =
      card.state === "open"
        ? buildApprovalCard(options, ctx.ref)
        : buildResolvedCard(options, resolvedLine(card, ctx, labels));
    return { element, text: fallback };
  }
  if (card.kind === "choice") {
    const catalog = choiceCard(card, ctx);
    if (catalog) return { element: toChatSdkCard(catalog, ctx.channel, labels), text: fallback };
  }
  if (card.kind === "form" || card.kind === "text")
    return { element: formEntry(card, ctx, labels), text: fallback };
  return {
    element: toLinkCard(
      { title: fallback, body: body(card), link: ctx.link, state: card.state },
      labels,
    ),
    text: fallback,
  };
}

function resolvedLine(card: CardView, ctx: CardRenderContext, labels: CardLabels): string {
  const answer = record(card.answer);
  if (card.state === "fulfilled" && answer.confirmed === true) return ctx.decisions.approve;
  if (card.state === "fulfilled" && answer.confirmed === false) return ctx.decisions.decline;
  return labels.state[card.state];
}

export function formModal(card: CardView, ref: string, labels: CardLabels): ModalElement {
  return Modal({
    callbackId: FORM_MODAL_ID,
    title: clipGraphemes(title(card), 24),
    submitLabel: labels.actions.submit,
    privateMetadata: ref,
    children: cardFields(card).map((field) =>
      field.options.length > 0
        ? Select({
            id: field.name,
            label: clipGraphemes(field.label, 48),
            optional: !field.required,
            options: field.options.map((option) =>
              SelectOption({ label: clipGraphemes(option.label, 75), value: option.value }),
            ),
          })
        : TextInput({
            id: field.name,
            label: clipGraphemes(field.label, 48),
            optional: !field.required,
            multiline: field.type === "textarea",
            ...(field.placeholder ? { placeholder: field.placeholder } : {}),
          }),
    ),
  });
}

export type ChannelAnswer =
  | {
      readonly kind: "act";
      readonly ref: string;
      readonly action: "answer" | "cancel";
      readonly output?: Record<string, unknown>;
    }
  | { readonly kind: "open_form"; readonly ref: string }
  | { readonly kind: "unknown" };

export async function decodeAnswer(
  actionId: string,
  value: string | undefined,
  options: (ref: string) => Promise<Option[]>,
): Promise<ChannelAnswer> {
  if (actionId === APPROVE_ACTION_ID || actionId === DENY_ACTION_ID) {
    if (!value) return { kind: "unknown" };
    return {
      kind: "act",
      ref: value,
      action: "answer",
      output: { confirmed: actionId === APPROVE_ACTION_ID },
    };
  }
  if (actionId === FORM_ACTION_ID)
    return value ? { kind: "open_form", ref: value } : { kind: "unknown" };
  const decoded = decodeChannelAction(actionId, value);
  if (!decoded.ok) return { kind: "unknown" };
  const { ref, action, option } = decoded.value;
  if (action === "not_now" || action === "rephrase") return { kind: "act", ref, action: "cancel" };
  if (action !== "choose" || option === undefined) return { kind: "unknown" };
  const picked = (await options(ref))[option];
  return picked
    ? { kind: "act", ref, action: "answer", output: { value: picked.value } }
    : { kind: "unknown" };
}
