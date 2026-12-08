import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cardToGoogleCard } from "@chat-adapter/gchat";
import { type SlackCardElement, cardToBlockKit as slackBlocks } from "@chat-adapter/slack/blocks";
import { createTelegramAdapter } from "@chat-adapter/telegram";
import type { CardElement } from "chat";
import fc from "fast-check";
import { en } from "../../../ui/src/i18n/en.ts";
import { CARD_ACTIONS, type Card } from "../cards/kinds.ts";
import { ALL_SAMPLE_CARDS, SAMPLE_CARDS } from "../cards/samples.ts";
import { decodeChannelAction, encodeChannelAction, toChatSdkCard } from "./to-chat-sdk-card.ts";

const labels = en.catalog;
const GOLDEN_PATH = new URL("./fixtures/to-chat-sdk-card.golden.json", import.meta.url).pathname;
const TELEGRAM_CALLBACK_LIMIT = 64;

interface TelegramRequest {
  text: string;
  reply_markup?: { inline_keyboard: { text: string; callback_data?: string; url?: string }[][] };
}

const requests: TelegramRequest[] = [];
const realFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = Object.assign(
    async (_url: string | URL | Request, init?: RequestInit) => {
      if (typeof init?.body === "string") requests.push(JSON.parse(init.body));
      return Response.json({
        ok: true,
        result: { message_id: 1, date: 0, chat: { id: 5, type: "private" }, text: "" },
      });
    },
    { preconnect: realFetch.preconnect },
  );
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

function cardToBlockKit(card: CardElement) {
  const slackCard: SlackCardElement = JSON.parse(JSON.stringify(card));
  return slackBlocks(slackCard);
}

async function telegram(card: CardElement): Promise<TelegramRequest> {
  const adapter = createTelegramAdapter({
    botToken: "test",
    mode: "webhook",
    secretToken: "test",
    userName: "bot",
  });
  requests.length = 0;
  await adapter.postMessage("telegram:5", { card });
  const sent = requests[0];
  if (!sent) throw new Error("telegram sent nothing");
  return sent;
}

function rendersTitle(output: unknown, title: string): void {
  expect(JSON.stringify(output)).toContain(JSON.stringify(title).slice(1, -1));
}

describe("toChatSdkCard renders every card on every channel", () => {
  for (const card of ALL_SAMPLE_CARDS) {
    test(`${card.kind} on Slack (Block Kit)`, () => {
      const blocks = cardToBlockKit(toChatSdkCard(card, "slack", labels));
      expect(blocks.length).toBeGreaterThan(0);
      rendersTitle(blocks, card.title);
    });
    test(`${card.kind} on Google Chat (Cards v2)`, () => {
      rendersTitle(cardToGoogleCard(toChatSdkCard(card, "gchat", labels)), card.title);
    });
    test(`${card.kind} on Telegram (Bot API request)`, async () => {
      const sent = await telegram(toChatSdkCard(card, "telegram", labels));
      expect(sent.text.length).toBeGreaterThan(0);
      rendersTitle(sent, card.title);
    });
  }
});

async function channelOutputs(): Promise<unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, card] of Object.entries(SAMPLE_CARDS))
    out[name] = {
      slack: cardToBlockKit(toChatSdkCard(card, "slack", labels)),
      gchat: cardToGoogleCard(toChatSdkCard(card, "gchat", labels)),
      telegram: await telegram(toChatSdkCard(card, "telegram", labels)),
    };
  return JSON.parse(JSON.stringify(out));
}

describe("committed channel output", () => {
  test("toChatSdkCard snapshots", async () => {
    expect(await channelOutputs()).toEqual(JSON.parse(readFileSync(GOLDEN_PATH, "utf8")));
  });
});

describe("channel safety", () => {
  test("every Telegram button fits the 64-byte callback_data limit, even with maximal refs", async () => {
    for (const sample of ALL_SAMPLE_CARDS) {
      const card: Card = { ...sample, ref: "ABCDEFGHIJKL" };
      const sent = await telegram(toChatSdkCard(card, "telegram", labels));
      for (const row of sent.reply_markup?.inline_keyboard ?? []) {
        expect(row.length).toBeLessThanOrEqual(8);
        for (const key of row)
          if (key.callback_data)
            expect(new TextEncoder().encode(key.callback_data).length).toBeLessThanOrEqual(
              TELEGRAM_CALLBACK_LIMIT,
            );
      }
    }
  });

  test("Slack action ids are unique within each card", () => {
    for (const card of ALL_SAMPLE_CARDS) {
      const ids =
        JSON.stringify(cardToBlockKit(toChatSdkCard(card, "slack", labels))).match(
          /"action_id":"[^"]+"/g,
        ) ?? [];
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  test("a secret never reaches any channel", async () => {
    const card = SAMPLE_CARDS["secret-once"];
    const outputs = [
      JSON.stringify(cardToBlockKit(toChatSdkCard(card, "slack", labels))),
      JSON.stringify(cardToGoogleCard(toChatSdkCard(card, "gchat", labels))),
      JSON.stringify(await telegram(toChatSdkCard(card, "telegram", labels))),
    ];
    for (const output of outputs) {
      expect(output).not.toContain(card.secret);
      expect(output).toContain(card.link);
    }
  });

  test("closed cards keep their content but offer no buttons", () => {
    const card: Card = { ...SAMPLE_CARDS["final-run"], state: "superseded" };
    const blocks = JSON.stringify(cardToBlockKit(toChatSdkCard(card, "slack", labels)));
    expect(blocks).not.toContain('"type":"button"');
    expect(blocks).toContain(labels.state.superseded);
  });

  test("a final-run card links to the same card in Cockpit and takes a typed yes, never a button", async () => {
    const card = SAMPLE_CARDS["final-run"];
    const outputs = [
      JSON.stringify(cardToBlockKit(toChatSdkCard(card, "slack", labels))),
      JSON.stringify(cardToGoogleCard(toChatSdkCard(card, "gchat", labels))),
      JSON.stringify(await telegram(toChatSdkCard(card, "telegram", labels))).replaceAll(
        "\\\\",
        "",
      ),
    ];
    for (const output of outputs) {
      expect(output).toContain(card.link);
      expect(output).toContain(card.summary);
      expect(output).toContain(labels.finalRun.phase.ready);
      expect(output).toContain(JSON.stringify(labels.finalRun.typed).slice(1, -1));
      expect(output).not.toContain("sk.");
    }
    const done = JSON.stringify(
      cardToBlockKit(
        toChatSdkCard(
          { ...card, state: "fulfilled", phase: "done", outcome: "saved" },
          "slack",
          labels,
        ),
      ),
    );
    expect(done).toContain(labels.finalRun.outcome.saved);
    expect(done).not.toContain(JSON.stringify(labels.finalRun.typed).slice(1, -1));
  });

  test("Telegram turns a choice into one button per option", async () => {
    const sent = await telegram(toChatSdkCard(SAMPLE_CARDS.choice, "telegram", labels));
    const buttons = (sent.reply_markup?.inline_keyboard ?? []).flat().map((key) => key.text);
    expect(buttons).toEqual([
      ...SAMPLE_CARDS.choice.options.map((option) => option.label),
      labels.actions.rephrase,
    ]);
  });
});

describe("channel actions", () => {
  const actions = [...new Set(Object.values(CARD_ACTIONS).flat())];

  test("encode and decode round-trip", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9_-]{1,12}$/),
        fc.constantFrom(...actions),
        fc.option(fc.integer({ min: 0, max: 11 }), { nil: undefined }),
        (ref, action, option) => {
          const { id, value } = encodeChannelAction(ref, action, option);
          const decoded = decodeChannelAction(id, value);
          expect(decoded).toEqual({
            ok: true,
            value: option === undefined ? { ref, action } : { ref, action, option },
          });
        },
      ),
      { seed: 20261106, numRuns: 200 },
    );
  });

  test("foreign and malformed actions are refused", () => {
    expect(decodeChannelAction("approve", "c1").ok).toBe(false);
    expect(decodeChannelAction("sk.save_enable", "c1").ok).toBe(false);
    expect(decodeChannelAction("sk.delete_everything", "c1").ok).toBe(false);
    expect(decodeChannelAction("sk.save", "../../etc").ok).toBe(false);
  });
});
