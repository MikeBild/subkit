import type { Db } from "../../db/index.ts";
import { expireElicitationAndReactivate } from "../elicitations.ts";
import {
  type ActDecision,
  type ActRequest,
  type CardClosedCode,
  type ChatCardState,
  closedCode,
  decideAct,
} from "./model.ts";
import {
  type CardRecord,
  type CardView,
  cardSnapshot,
  cardView,
  claimCard,
  closeCard,
  listCards,
  loadCard,
  releaseCardClaim,
} from "./persistence/store.ts";

export interface CardRef {
  readonly tenant_id: string;
  readonly conversation_id: string;
  readonly card_id: string;
}

export type PreparedCardAct =
  | { kind: "not_found" }
  | { kind: "claimed"; record: CardRecord }
  | { kind: "replay"; card: CardView }
  | { kind: "busy"; card: CardView }
  | { kind: "unsupported"; card: CardView }
  | { kind: "closed"; code: CardClosedCode; card: CardView };

export const CARD_DEADLINE_PASSED = "deadline_passed";

function settled(
  record: CardRecord,
  decision: Exclude<ActDecision, { kind: "claim" } | { kind: "expire" }>,
): PreparedCardAct {
  const card = cardView(record);
  switch (decision.kind) {
    case "replay":
      return { kind: "replay", card };
    case "busy":
      return { kind: "busy", card };
    case "unsupported":
      return { kind: "unsupported", card };
    case "closed":
      return { kind: "closed", code: closedCode(decision.state), card };
  }
}

async function expire(db: Db, ref: CardRef, record: CardRecord): Promise<void> {
  if (record.card.elicitation_id) {
    await expireElicitationAndReactivate(
      {
        tenant_id: ref.tenant_id,
        conversation_id: ref.conversation_id,
        id: record.card.elicitation_id,
        reason: "prompt_expired",
      },
      db,
    );
    return;
  }
  await closeCard(db, {
    tenant_id: ref.tenant_id,
    card_id: ref.card_id,
    to: "expired",
    reason: CARD_DEADLINE_PASSED,
  });
}

export async function settleCardAct(
  db: Db,
  ref: CardRef,
  request: ActRequest,
  now: Date = new Date(),
): Promise<PreparedCardAct> {
  const record = await loadCard(db, ref);
  if (!record) return { kind: "not_found" };
  const decision = decideAct(cardSnapshot(record), request, now);
  if (decision.kind === "claim") return settled(record, { kind: "busy" });
  if (decision.kind === "expire") return settled(record, { kind: "closed", state: "expired" });
  return settled(record, decision);
}

export async function prepareCardAct(
  db: Db,
  ref: CardRef,
  request: ActRequest,
  now: Date = new Date(),
): Promise<PreparedCardAct> {
  const record = await loadCard(db, ref);
  if (!record) return { kind: "not_found" };
  const decision = decideAct(cardSnapshot(record), request, now);
  if (decision.kind === "expire") {
    await expire(db, ref, record);
    const expired = await loadCard(db, ref);
    if (!expired) return { kind: "not_found" };
    const state: Exclude<ChatCardState, "open"> =
      expired.card.state === "open" ? "expired" : expired.card.state;
    return { kind: "closed", code: closedCode(state), card: cardView(expired) };
  }
  if (decision.kind !== "claim") return settled(record, decision);
  if (await claimCard(db, { ...ref, request })) return { kind: "claimed", record };
  return settleCardAct(db, ref, request, now);
}

export async function releaseCardAct(db: Db, ref: CardRef): Promise<void> {
  await releaseCardClaim(db, { tenant_id: ref.tenant_id, card_id: ref.card_id });
}

export async function currentCard(db: Db, ref: CardRef): Promise<CardView | null> {
  const record = await loadCard(db, ref);
  return record ? cardView(record) : null;
}

export async function cardsOf(
  db: Db,
  p: { tenant_id: string; conversation_id: string },
): Promise<CardView[]> {
  const now = new Date();
  return (await listCards(db, p.tenant_id, p.conversation_id)).map((record) =>
    cardView(record, now),
  );
}
