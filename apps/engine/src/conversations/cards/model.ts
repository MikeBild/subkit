import { canonicalJson } from "../../crypto/index.ts";
import type { ChatCardKind, ChatCardState } from "../../db/index.ts";

export type { ChatCardKind, ChatCardState };

export const CARD_ACTIONS = ["answer", "cancel", "send", "dismiss"] as const;
export type CardAction = (typeof CARD_ACTIONS)[number];

export const SUPPORT_STATUSES = ["sent", "in_progress", "answered"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const CARD_CLAIM_TTL_MS = 2 * 60_000;

export interface CardSnapshot {
  readonly kind: ChatCardKind;
  readonly state: ChatCardState;
  readonly action: string | null;
  readonly answer: unknown;
  readonly acting_since: Date | null;
  readonly expires_at: Date | null;
  readonly elicitation_id: string | null;
  readonly elicitation_status: string | null;
  readonly elicitation_output: unknown;
}

export interface ActRequest {
  readonly action: CardAction;
  readonly output?: Record<string, unknown> | undefined;
}

export type ActDecision =
  | { kind: "claim" }
  | { kind: "replay" }
  | { kind: "busy" }
  | { kind: "expire" }
  | { kind: "unsupported" }
  | { kind: "closed"; state: Exclude<ChatCardState, "open"> };

const ACTIONS = {
  confirm: ["answer", "cancel"],
  choice: ["answer", "cancel"],
  multi: ["answer", "cancel"],
  text: ["answer", "cancel"],
  form: ["answer", "cancel"],
  support: ["send", "dismiss"],
  status: [],
  result: [],
} as const satisfies Record<ChatCardKind, readonly CardAction[]>;

export function actionsFor(kind: ChatCardKind): readonly CardAction[] {
  return ACTIONS[kind];
}

const CLOSED_CODES = {
  fulfilled: "card_already_answered",
  superseded: "card_superseded",
  expired: "card_expired",
  cancelled: "card_cancelled",
} as const satisfies Record<Exclude<ChatCardState, "open">, string>;

export type CardClosedCode = (typeof CLOSED_CODES)[keyof typeof CLOSED_CODES];

export function closedCode(state: Exclude<ChatCardState, "open">): CardClosedCode {
  return CLOSED_CODES[state];
}

function storedAction(card: CardSnapshot): string | null {
  if (card.action) return card.action;
  if (card.elicitation_status === "resolved") return "answer";
  if (card.elicitation_status === "cancelled") return "cancel";
  return null;
}

function storedAnswer(card: CardSnapshot): unknown {
  return card.action ? card.answer : card.elicitation_output;
}

function sameRequest(card: CardSnapshot, request: ActRequest): boolean {
  if (storedAction(card) !== request.action) return false;
  if (request.action === "cancel" || request.action === "dismiss") return true;
  return canonicalJson(storedAnswer(card) ?? {}) === canonicalJson(request.output ?? {});
}

function claimIsLive(card: CardSnapshot, now: Date): boolean {
  return (
    card.acting_since !== null && now.getTime() - card.acting_since.getTime() < CARD_CLAIM_TTL_MS
  );
}

export function decideAct(card: CardSnapshot, request: ActRequest, now: Date): ActDecision {
  if (card.state !== "open") {
    if (card.state === "fulfilled" || card.state === "cancelled") {
      if (sameRequest(card, request)) return { kind: "replay" };
    }
    return { kind: "closed", state: card.state };
  }
  if (!actionsFor(card.kind).includes(request.action)) return { kind: "unsupported" };
  if (claimIsLive(card, now))
    return sameRequest(card, request) ? { kind: "replay" } : { kind: "busy" };
  if (card.expires_at !== null && card.expires_at.getTime() <= now.getTime())
    return { kind: "expire" };
  return { kind: "claim" };
}

export function cardQuestion(input: unknown, summary: string): string {
  const question =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as { question?: unknown }).question
      : undefined;
  return typeof question === "string" && question.trim() ? question : summary;
}

export function supportStatusAfter(current: SupportStatus, next: SupportStatus): SupportStatus {
  return SUPPORT_STATUSES.indexOf(next) > SUPPORT_STATUSES.indexOf(current) ? next : current;
}
