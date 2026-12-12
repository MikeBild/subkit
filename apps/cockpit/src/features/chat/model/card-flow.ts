import { z } from "zod";

export const SERVER_CARD_KINDS = [
  "confirm",
  "choice",
  "multi",
  "text",
  "form",
  "support",
  "status",
  "result",
] as const;
export const SERVER_CARD_STATES = [
  "open",
  "fulfilled",
  "superseded",
  "expired",
  "cancelled",
] as const;
export const CARD_ACTS = ["answer", "cancel", "send", "dismiss"] as const;

export type ServerCardKind = (typeof SERVER_CARD_KINDS)[number];
export type ServerCardState = (typeof SERVER_CARD_STATES)[number];
export type CardAct = (typeof CARD_ACTS)[number];
export type CardId = string & { readonly __brand: "CardId" };

const RecordSchema = z.record(z.string(), z.unknown());

export const ServerCardSchema = z.object({
  id: z.string().min(1),
  conversation_id: z.string().min(1),
  kind: z.enum(SERVER_CARD_KINDS),
  state: z.enum(SERVER_CARD_STATES),
  question: z.string().nullable(),
  summary: z.string().nullable(),
  tool_name: z.string().nullable(),
  tool_call_id: z.string().nullable(),
  elicitation_id: z.string().nullable(),
  parent_message_id: z.string().nullable(),
  input: RecordSchema.nullable(),
  payload: RecordSchema,
  action: z.string().nullable(),
  answer: z.unknown(),
  reason: z.string().nullable(),
  superseded_by: z.string().nullable(),
  acting: z.boolean(),
  expires_at: z.string().nullable(),
  resolved_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type ServerCard = z.infer<typeof ServerCardSchema>;

export function parseServerCard(value: unknown): ServerCard | null {
  const parsed = ServerCardSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function cardIdOf(card: Pick<ServerCard, "id">): CardId {
  return card.id as CardId;
}

export interface ActRequest {
  readonly action: CardAct;
  readonly output?: Readonly<Record<string, unknown>>;
}

export type CardFailure =
  | { readonly kind: "network" }
  | { readonly kind: "refused"; readonly code: string };

export interface CardEntry {
  readonly card: ServerCard;
  readonly pending: ActRequest | null;
  readonly failure: CardFailure | null;
  readonly typed: string | null;
  readonly typedAt: string | null;
}

export interface CardFlow {
  readonly cards: Readonly<Record<string, CardEntry>>;
}

export const EMPTY_CARD_FLOW: CardFlow = { cards: {} };

export type CardEvent =
  | { readonly type: "reset" }
  | { readonly type: "received"; readonly cards: readonly ServerCard[] }
  | {
      readonly type: "act";
      readonly cardId: CardId;
      readonly request: ActRequest;
      readonly typed?: string;
    }
  | { readonly type: "settled"; readonly card: ServerCard }
  | {
      readonly type: "refused";
      readonly cardId: CardId;
      readonly code: string;
      readonly card: ServerCard | null;
    }
  | { readonly type: "failed"; readonly cardId: CardId }
  | {
      readonly type: "typed";
      readonly cardId: CardId;
      readonly text: string;
      readonly at?: string;
    };

type Transition<T extends CardEvent["type"]> = (
  flow: CardFlow,
  event: Extract<CardEvent, { type: T }>,
) => CardFlow;

const newer = (incoming: ServerCard, current: ServerCard) =>
  Date.parse(incoming.updated_at) >= Date.parse(current.updated_at);

function merge(entry: CardEntry | undefined, card: ServerCard): CardEntry {
  if (!entry) return { card, pending: null, failure: null, typed: null, typedAt: null };
  if (entry.card.state !== "open" && card.state === "open") return entry;
  if (!newer(card, entry.card) && card.state === entry.card.state) return entry;
  return {
    ...entry,
    card,
    pending: card.state === "open" ? entry.pending : null,
  };
}

function put(flow: CardFlow, entry: CardEntry): CardFlow {
  if (flow.cards[entry.card.id] === entry) return flow;
  return { cards: { ...flow.cards, [entry.card.id]: entry } };
}

export function canAct(entry: CardEntry | undefined): entry is CardEntry {
  return (
    entry !== undefined &&
    entry.card.state === "open" &&
    !entry.card.acting &&
    entry.pending === null
  );
}

const TRANSITIONS: { readonly [K in CardEvent["type"]]: Transition<K> } = {
  reset: () => EMPTY_CARD_FLOW,
  received: (flow, event) =>
    event.cards.reduce((next, card) => put(next, merge(next.cards[card.id], card)), flow),
  act: (flow, event) => {
    const entry = flow.cards[event.cardId];
    if (!canAct(entry)) return flow;
    return put(flow, {
      ...entry,
      pending: event.request,
      failure: null,
      typed: event.typed ?? entry.typed,
    });
  },
  settled: (flow, event) => {
    const entry = merge(flow.cards[event.card.id], event.card);
    return put(flow, { ...entry, card: event.card, pending: null, failure: null });
  },
  refused: (flow, event) => {
    const current = flow.cards[event.cardId];
    const base = event.card ? merge(current, event.card) : current;
    if (!base) return flow;
    return put(flow, {
      ...base,
      pending: null,
      failure: { kind: "refused", code: event.code },
    });
  },
  failed: (flow, event) => {
    const entry = flow.cards[event.cardId];
    if (!entry) return flow;
    return put(flow, { ...entry, pending: null, failure: { kind: "network" } });
  },
  typed: (flow, event) => {
    const entry = flow.cards[event.cardId];
    const text = event.text.trim();
    if (!entry || !text || entry.typed === text) return flow;
    return put(flow, { ...entry, typed: text, typedAt: event.at ?? null });
  },
};

export function reduceCardFlow(flow: CardFlow, event: CardEvent): CardFlow {
  switch (event.type) {
    case "reset":
      return TRANSITIONS.reset(flow, event);
    case "received":
      return TRANSITIONS.received(flow, event);
    case "act":
      return TRANSITIONS.act(flow, event);
    case "settled":
      return TRANSITIONS.settled(flow, event);
    case "refused":
      return TRANSITIONS.refused(flow, event);
    case "failed":
      return TRANSITIONS.failed(flow, event);
    case "typed":
      return TRANSITIONS.typed(flow, event);
    default:
      return assertNever(event);
  }
}

export function assertNever(value: never): never {
  throw new Error(`unexpected ${JSON.stringify(value)}`);
}

export function isCardBusy(entry: CardEntry | undefined): boolean {
  return entry !== undefined && (entry.pending !== null || entry.card.acting);
}

export type ClosedNote =
  | { readonly kind: "superseded"; readonly by: string | null }
  | { readonly kind: "expired"; readonly reason: string | null }
  | { readonly kind: "cancelled" }
  | {
      readonly kind: "fulfilled";
      readonly typed: string | null;
      readonly rule: string | null;
      readonly savedOnly?: boolean;
    };

function savedOnly(answer: unknown): boolean {
  return (
    answer !== null &&
    typeof answer === "object" &&
    (answer as { saved_only?: unknown }).saved_only === true
  );
}

function confirmingRule(answer: unknown): string | null {
  if (!answer || typeof answer !== "object") return null;
  const { approval_source, approval_rule } = answer as {
    approval_source?: unknown;
    approval_rule?: { name?: unknown } | null;
  };
  return approval_source === "rule" && typeof approval_rule?.name === "string"
    ? approval_rule.name
    : null;
}

export function cardHeadline(card: ServerCard): string {
  const problem = card.payload.problem;
  return (
    card.question?.trim() ||
    card.summary?.trim() ||
    (typeof problem === "string" ? problem.trim() : "") ||
    card.kind
  );
}

export function closedNote(flow: CardFlow, entry: CardEntry): ClosedNote | null {
  const { card } = entry;
  switch (card.state) {
    case "open":
      return null;
    case "superseded": {
      const next = card.superseded_by ? flow.cards[card.superseded_by] : undefined;
      return { kind: "superseded", by: next ? cardHeadline(next.card) : null };
    }
    case "expired":
      return { kind: "expired", reason: card.reason };
    case "cancelled":
      return { kind: "cancelled" };
    case "fulfilled":
      return {
        kind: "fulfilled",
        typed: entry.typed,
        rule: confirmingRule(card.answer),
        savedOnly: savedOnly(card.answer),
      };
    default:
      return assertNever(card.state);
  }
}

export function openQuestionCard(flow: CardFlow): CardEntry | null {
  const open = Object.values(flow.cards).filter(
    (entry) =>
      entry.card.state === "open" &&
      entry.card.kind !== "status" &&
      entry.card.elicitation_id !== null,
  );
  return open.length === 1 ? (open[0] ?? null) : null;
}

export function cardIdForElicitation(flow: CardFlow, elicitationId: string): CardId | null {
  const entry = Object.values(flow.cards).find(
    (current) => current.card.elicitation_id === elicitationId,
  );
  return entry ? cardIdOf(entry.card) : null;
}

export function cardsSince(flow: CardFlow, since: string | null): CardEntry[] {
  const from = since ? Date.parse(since) : Number.NEGATIVE_INFINITY;
  return Object.values(flow.cards)
    .filter((entry) => Date.parse(entry.card.updated_at) >= from)
    .sort((a, b) => a.card.created_at.localeCompare(b.card.created_at));
}
