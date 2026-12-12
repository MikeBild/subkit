import { describe, expect, test } from "bun:test";
import {
  type CardEvent,
  type CardFlow,
  canAct,
  cardIdForElicitation,
  cardIdOf,
  closedNote,
  EMPTY_CARD_FLOW,
  isCardBusy,
  openQuestionCard,
  parseServerCard,
  reduceCardFlow,
} from "./card-flow";
import { later, serverCard } from "./card-samples";

const run = (events: readonly CardEvent[], from: CardFlow = EMPTY_CARD_FLOW) =>
  events.reduce(reduceCardFlow, from);

const id = cardIdOf({ id: "card-1" });
const answer = { action: "answer", output: { confirmed: true } } as const;

describe("card flow transitions", () => {
  test("a received open card can be acted on once; a second click is ignored", () => {
    const acting = run([
      { type: "received", cards: [serverCard()] },
      { type: "act", cardId: id, request: answer },
    ]);
    expect(acting.cards[id]?.pending).toEqual(answer);
    expect(isCardBusy(acting.cards[id])).toBe(true);
    const again = reduceCardFlow(acting, {
      type: "act",
      cardId: id,
      request: { action: "cancel" },
    });
    expect(again).toBe(acting);
  });

  test("the server's acting flag counts as busy and blocks a click", () => {
    const flow = run([{ type: "received", cards: [serverCard({ acting: true })] }]);
    expect(canAct(flow.cards[id])).toBe(false);
    expect(reduceCardFlow(flow, { type: "act", cardId: id, request: answer })).toBe(flow);
  });

  test("settling replaces the card and clears the pending click", () => {
    const done = serverCard({ state: "fulfilled", updated_at: later(1), action: "answer" });
    const flow = run([
      { type: "received", cards: [serverCard()] },
      { type: "act", cardId: id, request: answer },
      { type: "settled", card: done },
    ]);
    expect(flow.cards[id]?.card.state).toBe("fulfilled");
    expect(flow.cards[id]?.pending).toBeNull();
  });

  test("a closed card never reopens, even from a late open snapshot", () => {
    const closed = serverCard({ state: "superseded", updated_at: later(2) });
    const flow = run([
      { type: "received", cards: [closed] },
      { type: "received", cards: [serverCard({ updated_at: later(5) })] },
    ]);
    expect(flow.cards[id]?.card.state).toBe("superseded");
  });

  test("an older snapshot of the same state does not replace a newer one", () => {
    const fresh = serverCard({ updated_at: later(3), question: "Neu?" });
    const flow = run([
      { type: "received", cards: [fresh] },
      { type: "received", cards: [serverCard({ question: "Alt?" })] },
    ]);
    expect(flow.cards[id]?.card.question).toBe("Neu?");
  });

  test("a refusal keeps the server card and records the code", () => {
    const superseded = serverCard({
      state: "superseded",
      updated_at: later(1),
      superseded_by: "card-2",
    });
    const flow = run([
      { type: "received", cards: [serverCard()] },
      { type: "act", cardId: id, request: answer },
      { type: "refused", cardId: id, code: "card_superseded", card: superseded },
    ]);
    expect(flow.cards[id]?.failure).toEqual({ kind: "refused", code: "card_superseded" });
    expect(flow.cards[id]?.card.state).toBe("superseded");
    expect(flow.cards[id]?.pending).toBeNull();
  });

  test("a network failure frees the card for another try", () => {
    const flow = run([
      { type: "received", cards: [serverCard()] },
      { type: "act", cardId: id, request: answer },
      { type: "failed", cardId: id },
    ]);
    expect(flow.cards[id]?.failure).toEqual({ kind: "network" });
    expect(canAct(flow.cards[id])).toBe(true);
  });

  test("events for unknown cards change nothing", () => {
    for (const event of [
      { type: "act", cardId: id, request: answer },
      { type: "failed", cardId: id },
      { type: "refused", cardId: id, code: "card_busy", card: null },
      { type: "typed", cardId: id, text: "ja" },
    ] as const satisfies readonly CardEvent[])
      expect(reduceCardFlow(EMPTY_CARD_FLOW, event)).toBe(EMPTY_CARD_FLOW);
  });

  test("reset empties the flow when the conversation changes", () => {
    const flow = run([{ type: "received", cards: [serverCard()] }, { type: "reset" }]);
    expect(flow).toEqual(EMPTY_CARD_FLOW);
  });
});

describe("closed card notes", () => {
  test("a superseded card names the card that replaced it", () => {
    const flow = run([
      {
        type: "received",
        cards: [
          serverCard({ state: "superseded", superseded_by: "card-2" }),
          serverCard({ id: "card-2", elicitation_id: "card-2", question: "Nur speichern?" }),
        ],
      },
    ]);
    const entry = flow.cards[id];
    expect(entry && closedNote(flow, entry)).toEqual({ kind: "superseded", by: "Nur speichern?" });
  });

  test("an expired card carries its reason, an open card has no note", () => {
    const flow = run([
      {
        type: "received",
        cards: [
          serverCard({ state: "expired", reason: "deadline_passed" }),
          serverCard({ id: "card-2" }),
        ],
      },
    ]);
    const expired = flow.cards[id];
    const open = flow.cards["card-2"];
    expect(expired && closedNote(flow, expired)).toEqual({
      kind: "expired",
      reason: "deadline_passed",
    });
    expect(open && closedNote(flow, open)).toBeNull();
  });

  test("a typed answer is shown on the fulfilled card", () => {
    const flow = run([
      { type: "received", cards: [serverCard()] },
      { type: "typed", cardId: id, text: " ja " },
      { type: "settled", card: serverCard({ state: "fulfilled", updated_at: later(1) }) },
    ]);
    const entry = flow.cards[id];
    expect(entry && closedNote(flow, entry)).toEqual({
      kind: "fulfilled",
      typed: "ja",
      rule: null,
      savedOnly: false,
    });
  });

  test("a typed answer maps its elicitation to the matching card when several cards exist", () => {
    const initial = run([
      {
        type: "received",
        cards: [
          serverCard({ id: "card-1", elicitation_id: "elicitation-1" }),
          serverCard({ id: "card-2", elicitation_id: "elicitation-2" }),
        ],
      },
    ]);
    const cardId = cardIdForElicitation(initial, "elicitation-2");
    expect(cardId).toBe(cardIdOf({ id: "card-2" }));
    if (!cardId) throw new Error("Expected a card for the elicitation");
    const flow = reduceCardFlow(initial, { type: "typed", cardId, text: "ja" });
    expect(flow.cards["card-1"]?.typed).toBeNull();
    expect(flow.cards["card-2"]?.typed).toBe("ja");
  });

  test("a card a workspace rule confirmed names the rule", () => {
    const flow = run([
      {
        type: "received",
        cards: [
          serverCard({
            state: "fulfilled",
            answer: {
              confirmed: true,
              approval_source: "rule",
              approval_rule: { name: "POST https://notes.example.test/notes" },
            },
          }),
        ],
      },
    ]);
    const entry = flow.cards[id];
    expect(entry && closedNote(flow, entry)).toEqual({
      kind: "fulfilled",
      typed: null,
      rule: "POST https://notes.example.test/notes",
      savedOnly: false,
    });
  });

  test("a typed save-only reply reads as saved, not as a confirmed run", () => {
    const flow = run([
      { type: "received", cards: [serverCard()] },
      { type: "typed", cardId: id, text: "nur speichern" },
      {
        type: "settled",
        card: serverCard({
          state: "fulfilled",
          updated_at: later(1),
          answer: { confirmed: true, saved_only: true, approval_source: "typed" },
        }),
      },
    ]);
    const entry = flow.cards[id];
    expect(entry && closedNote(flow, entry)).toEqual({
      kind: "fulfilled",
      typed: "nur speichern",
      rule: null,
      savedOnly: true,
    });
  });
});

describe("boundary and selection", () => {
  test("the one open question card is found; two open cards are ambiguous", () => {
    const one = run([{ type: "received", cards: [serverCard()] }]);
    expect(openQuestionCard(one)?.card.id).toBe("card-1");
    const two = run(
      [{ type: "received", cards: [serverCard({ id: "card-2", elicitation_id: "card-2" })] }],
      one,
    );
    expect(openQuestionCard(two)).toBeNull();
  });

  test("status cards without a question never count as the open question", () => {
    const flow = run([
      { type: "received", cards: [serverCard({ kind: "status", elicitation_id: null })] },
    ]);
    expect(openQuestionCard(flow)).toBeNull();
  });

  test("an invalid card is refused at the boundary", () => {
    expect(parseServerCard({ id: "x" })).toBeNull();
    expect(parseServerCard(serverCard())?.id).toBe("card-1");
  });
});
