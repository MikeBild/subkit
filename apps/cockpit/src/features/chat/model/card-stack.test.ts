import { describe, expect, test } from "bun:test";
import { actFromCatalog, cardRef, supportDelivery, toCatalogCard } from "./card-catalog";
import {
  type CardEvent,
  cardIdOf,
  EMPTY_CARD_FLOW,
  reduceCardFlow,
  type ServerCard,
} from "./card-flow";
import { CARD_TIME, later, serverCard } from "./card-samples";
import { cardStackOf, type StackMessage, stackMessagesOf } from "./card-stack";

const LABELS = { support: "Report a problem", status: "Report a problem" };

const report = {
  report: {
    problem: "Saving fails",
    context: {
      conversation_id: "conversation-1",
      error_code: "timeout",
      workflow_id: "wf-12345678",
    },
    diagnostics: { route: "/chat/conversation-1", client_kind: "browser" },
  },
};

const supportCard = (patch: Partial<ServerCard> = {}) =>
  serverCard({
    id: "support-1",
    kind: "support",
    tool_name: "report_problem",
    input: report,
    ...patch,
  });

const statusCard = (status: string, patch: Partial<ServerCard> = {}) =>
  serverCard({
    id: "status-1",
    kind: "status",
    elicitation_id: null,
    question: null,
    payload: { support_status: status, problem: "Saving fails" },
    ...patch,
  });

const flowOf = (...cards: ServerCard[]) =>
  reduceCardFlow(EMPTY_CARD_FLOW, { type: "received", cards });

describe("engine card to catalog card", () => {
  test("a support question becomes a catalog support draft with facts", () => {
    const card = toCatalogCard(supportCard(), LABELS);
    expect(card?.kind).toBe("support");
    if (card?.kind !== "support") return;
    expect(card.delivery).toBe("draft");
    expect(card.problem).toBe("Saving fails");
    expect(card.context).toContainEqual({ label: "error_code", value: "timeout" });
    expect(card.diagnostics).toContain("route: /chat/conversation-1");
  });

  test("support status cards map their delivery; other status cards do not", () => {
    expect(supportDelivery(statusCard("in_progress"))).toBe("inProgress");
    expect(supportDelivery(statusCard("answered"))).toBe("answered");
    expect(supportDelivery(serverCard({ kind: "status", payload: {} }))).toBeNull();
  });

  test("a choice with valid options renders through the catalog", () => {
    const card = toCatalogCard(
      serverCard({
        kind: "choice",
        question: "How often?",
        input: {
          options: [
            { value: "daily", label: "Daily" },
            { value: "weekly", label: "Weekly" },
          ],
        },
      }),
      LABELS,
    );
    expect(card?.kind).toBe("choice");
    expect(card?.ref).toBe(cardRef("card-1"));
  });

  test("a card the catalog cannot express falls back to the existing component", () => {
    const invalid = serverCard({
      kind: "choice",
      question: "How often?",
      input: {
        options: [
          { value: "Not Valid!", label: "x" },
          { value: "b", label: "y" },
        ],
      },
    });
    expect(toCatalogCard(invalid, LABELS)).toBeNull();
    expect(toCatalogCard(serverCard({ kind: "confirm" }), LABELS)).toBeNull();
    expect(toCatalogCard(supportCard({ input: {} }), LABELS)).toBeNull();
  });

  test("catalog actions map to the act route", () => {
    const choice = serverCard({ kind: "choice" });
    expect(actFromCatalog(choice, "choose", { value: "daily" })).toEqual({
      action: "answer",
      output: { value: "daily" },
    });
    expect(actFromCatalog(choice, "not_now", {})).toEqual({ action: "cancel" });
    expect(actFromCatalog(supportCard(), "not_now", {})).toEqual({ action: "dismiss" });
    expect(actFromCatalog(supportCard(), "send", { problem: " Neu " })).toEqual({
      action: "send",
      output: { problem: "Neu" },
    });
    expect(actFromCatalog(choice, "choose", {})).toBeNull();
    expect(actFromCatalog(choice, "unknown", {})).toBeNull();
  });
});

describe("card stack", () => {
  const user: StackMessage = { id: "m1", role: "user", created_at: later(1), text: "Hallo" };

  test("closed cards since the last user message show with their note", () => {
    const flow = flowOf(
      serverCard({ id: "old", elicitation_id: "old", state: "expired", updated_at: CARD_TIME }),
      serverCard({ id: "new", elicitation_id: "new", state: "superseded", updated_at: later(2) }),
      serverCard({ id: "done", elicitation_id: "done", state: "fulfilled", updated_at: later(2) }),
    );
    const stack = cardStackOf(flow, [user], LABELS);
    expect(stack.closed.map((item): string => item.id)).toEqual(["new"]);
    expect(stack.closed[0]?.note).toEqual({ kind: "superseded", by: null });
  });

  test("a card a workspace rule confirmed stays in the chat with the rule's name", () => {
    const flow = flowOf(
      serverCard({
        id: "ruled",
        elicitation_id: "ruled",
        state: "fulfilled",
        updated_at: later(2),
        answer: {
          confirmed: true,
          approval_source: "rule",
          approval_rule: { name: "POST https://notes.example.test/notes" },
        },
      }),
    );
    const stack = cardStackOf(flow, [user], LABELS);
    expect(stack.closed.map((item): string => item.id)).toEqual(["ruled"]);
    expect(stack.closed[0]?.note).toEqual({
      kind: "fulfilled",
      typed: null,
      rule: "POST https://notes.example.test/notes",
      savedOnly: false,
    });
  });

  test("a typed confirmation stays visible when its server timestamp predates the reply", () => {
    const events: CardEvent[] = [
      {
        type: "received",
        cards: [
          serverCard({
            id: "typed-card",
            elicitation_id: "typed-elicitation",
            updated_at: CARD_TIME,
          }),
        ],
      } as const,
      {
        type: "typed",
        cardId: cardIdOf({ id: "typed-card" }),
        text: "ja",
        at: later(2),
      } as const,
      {
        type: "settled",
        card: serverCard({
          id: "typed-card",
          elicitation_id: "typed-elicitation",
          state: "fulfilled",
          updated_at: CARD_TIME,
        }),
      } as const,
    ];
    const flow = events.reduce(reduceCardFlow, EMPTY_CARD_FLOW);
    expect(cardStackOf(flow, [user], LABELS).closed.map((item): string => item.id)).toEqual([
      "typed-card",
    ]);
  });

  test("a typed confirmation from an earlier turn is hidden after a later reply", () => {
    const events: CardEvent[] = [
      {
        type: "received",
        cards: [
          serverCard({
            id: "typed-card",
            elicitation_id: "typed-elicitation",
            state: "fulfilled",
            updated_at: CARD_TIME,
          }),
        ],
      } as const,
      {
        type: "typed",
        cardId: cardIdOf({ id: "typed-card" }),
        text: "ja",
        at: later(1),
      } as const,
    ];
    const flow = events.reduce(reduceCardFlow, EMPTY_CARD_FLOW);
    expect(cardStackOf(flow, [{ ...user, created_at: later(2) }], LABELS).closed).toEqual([]);
  });

  test("an open support card and the status of a sent request show as support items", () => {
    const reply: StackMessage = {
      id: "reply-1",
      role: "assistant",
      created_at: later(9),
      text: "Neu anmelden.",
    };
    const flow = flowOf(
      supportCard(),
      statusCard("answered", {
        state: "fulfilled",
        payload: { support_status: "answered", problem: "x", reply_message_id: "reply-1" },
      }),
    );
    const stack = cardStackOf(flow, [user, reply], LABELS);
    expect(stack.support.map((item): string[] => [item.id, item.phase])).toEqual([
      ["support-1", "draft"],
      ["status-1", "answered"],
    ]);
    expect(stack.support[0]?.lastError).toBe("timeout");
    expect(stack.support[0]?.context).toEqual(["@wf-12345"]);
    expect(stack.support[1]?.reply).toEqual({ text: "Neu anmelden.", at: later(9) });
  });

  test("a relay refusal keeps the draft and says why, unlike a network failure", () => {
    const id = cardIdOf(supportCard());
    const refused = reduceCardFlow(flowOf(supportCard()), {
      type: "refused",
      cardId: id,
      code: "support_relay_refused",
      card: null,
    });
    expect(cardStackOf(refused, [user], LABELS).support[0]).toMatchObject({
      phase: "draft",
      failed: true,
      refused: true,
    });
    const lost = reduceCardFlow(flowOf(supportCard()), { type: "failed", cardId: id });
    expect(cardStackOf(lost, [user], LABELS).support[0]).toMatchObject({
      failed: true,
      refused: false,
    });
  });

  test("a support draft says up front when sending still needs an approval", () => {
    const blocked = supportCard({
      input: { ...report, relay: { workflow_id: "wf-support-send", ready: false } },
    });
    expect(cardStackOf(flowOf(blocked), [user], LABELS).support[0]?.approvalNeeded).toEqual({
      workflowId: "wf-support-send",
    });
    const ready = supportCard({
      input: { ...report, relay: { workflow_id: "wf-support-send", ready: true } },
    });
    expect(cardStackOf(flowOf(ready), [user], LABELS).support[0]?.approvalNeeded).toBeNull();
    expect(
      cardStackOf(flowOf(supportCard()), [user], LABELS).support[0]?.approvalNeeded,
    ).toBeNull();
  });

  test("a dismissed support draft leaves the stack as a cancelled note", () => {
    const flow = flowOf(supportCard({ state: "cancelled", updated_at: later(3) }));
    const stack = cardStackOf(flow, [user], LABELS);
    expect(stack.support).toEqual([]);
    expect(stack.closed[0]?.note).toEqual({ kind: "cancelled" });
  });

  test("run result cards stay out of the stack because the run tool shows them once", () => {
    const result = (id: string, state: ServerCard["state"]) =>
      serverCard({
        id,
        kind: "result",
        elicitation_id: null,
        question: null,
        state,
        updated_at: later(4),
        payload: { execution_id: id, phase: state === "open" ? "running" : "final" },
      });
    const flow = flowOf(result("run-1", "open"), result("run-2", "fulfilled"));
    const stack = cardStackOf(flow, [user], LABELS);
    expect(stack.closed).toEqual([]);
    expect(stack.support).toEqual([]);
  });

  test("message text is flattened from parts", () => {
    expect(
      stackMessagesOf([
        {
          id: "a",
          role: "assistant",
          created_at: CARD_TIME,
          parts: [{ type: "text", text: "Eins" }, "Zwei", { type: "tool" }],
        },
      ]),
    ).toEqual([{ id: "a", role: "assistant", created_at: CARD_TIME, text: "Eins\nZwei" }]);
  });
});
