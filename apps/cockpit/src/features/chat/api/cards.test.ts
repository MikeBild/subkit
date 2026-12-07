import { afterEach, describe, expect, mock, test } from "bun:test";
import { serverCard } from "../model/card-samples";
import { actOnCard, cardFromEvent, cardsFromUiMessageStream } from "./cards";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const sse = (frames: readonly [string, unknown][]) =>
  new Response(
    frames.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );

const answer = { action: "answer", output: { confirmed: true } } as const;

describe("card stream parsing", () => {
  test("resume reads every data-card chunk and keeps the latest state per card", () => {
    const open = serverCard();
    const done = serverCard({ state: "fulfilled" });
    const text = [
      `data: ${JSON.stringify({ type: "start" })}`,
      `data: ${JSON.stringify({ type: "data-card", id: open.id, data: open })}`,
      `data: ${JSON.stringify({ type: "data-card", id: done.id, data: done })}`,
      `data: ${JSON.stringify({ type: "data-card", data: { id: "broken" } })}`,
      "data: [DONE]",
    ].join("\n\n");
    expect(cardsFromUiMessageStream(text).map((card) => card.state)).toEqual(["fulfilled"]);
  });

  test("classic data parts and UI chunks both carry cards", () => {
    expect(cardFromEvent({ type: "data_part", data_type: "card", payload: serverCard() })?.id).toBe(
      "card-1",
    );
    expect(cardFromEvent({ type: "data_part", data_type: "playbook", payload: {} })).toBeNull();
    expect(cardFromEvent({ type: "text_delta", text: "x" })).toBeNull();
  });
});

describe("acting on a card", () => {
  test("a claimed click streams events and settles with the final card", async () => {
    const calls: { path: string; body: unknown }[] = [];
    globalThis.fetch = mock(async (path: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ path: String(path), body: JSON.parse(String(init?.body)) });
      return sse([
        ["text_delta", { type: "text_delta", text: "Gespeichert" }],
        [
          "data_part",
          { type: "data_part", data_type: "card", payload: serverCard({ state: "fulfilled" }) },
        ],
        ["outcome", { conversation: { id: "conversation-1" } }],
      ]);
    }) as unknown as typeof fetch;
    const events: string[] = [];
    const result = await actOnCard("conversation-1", "card-1", answer, (event) =>
      events.push(event.type),
    );
    expect(calls).toEqual([
      { path: "/v1/conversations/conversation-1/cards/card-1/act", body: answer },
    ]);
    expect(result).toMatchObject({ kind: "settled", card: { state: "fulfilled" } });
    expect(events).toEqual(["text_delta", "data_part"]);
  });

  test("a repeated click is answered from the stored result", async () => {
    globalThis.fetch = mock(async () =>
      Response.json({ card: serverCard({ state: "fulfilled" }), replayed: true, outcome: null }),
    ) as unknown as typeof fetch;
    expect(await actOnCard("conversation-1", "card-1", answer)).toMatchObject({ kind: "replayed" });
  });

  test("a closed card returns its code and current state", async () => {
    globalThis.fetch = mock(async () =>
      Response.json(
        {
          code: "card_superseded",
          message: "The card is superseded.",
          details: { card: serverCard({ state: "superseded" }) },
        },
        { status: 409 },
      ),
    ) as unknown as typeof fetch;
    expect(await actOnCard("conversation-1", "card-1", answer)).toMatchObject({
      kind: "refused",
      code: "card_superseded",
      card: { state: "superseded" },
    });
  });

  test("a stream that only returns the closed card is a refusal", async () => {
    globalThis.fetch = mock(async () =>
      sse([
        [
          "data_part",
          { type: "data_part", data_type: "card", payload: serverCard({ state: "expired" }) },
        ],
      ]),
    ) as unknown as typeof fetch;
    expect(await actOnCard("conversation-1", "card-1", answer)).toMatchObject({
      kind: "refused",
      code: "card_expired",
    });
  });

  test("an error frame and a server failure throw", async () => {
    globalThis.fetch = mock(async () =>
      sse([["error", { code: "elicitation_validation_failed", message: "invalid" }]]),
    ) as unknown as typeof fetch;
    await expect(actOnCard("conversation-1", "card-1", answer)).rejects.toMatchObject({
      code: "elicitation_validation_failed",
    });
    globalThis.fetch = mock(async () =>
      Response.json({ code: "card_action_unsupported", message: "no" }, { status: 422 }),
    ) as unknown as typeof fetch;
    await expect(actOnCard("conversation-1", "card-1", answer)).rejects.toMatchObject({
      status: 422,
    });
  });
});
