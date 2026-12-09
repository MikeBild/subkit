import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { MessagingChannel } from "@catalog/cards/fallback.ts";
import { channelLabels } from "@catalog/channels/labels.ts";
import { cardToGoogleCard } from "@chat-adapter/gchat";
import { cardToBlockKit, type SlackCardElement } from "@chat-adapter/slack/blocks";
import { createTelegramAdapter } from "@chat-adapter/telegram";
import type { CardElement } from "chat";
import type { CardView } from "../../../conversations/public/elicitation.ts";
import { CHAT_CARD_KINDS } from "../../../db/schema/chat_cards.ts";
import { cardView } from "../../../test-helpers/chat/card-view.ts";
import { SLACK_DECISION_COPY } from "../../i18n/slack-decisions.ts";
import { cardRef } from "../../persistence/card-messages.ts";
import { decodeAnswer, FORM_ACTION_ID, formModal, renderCard } from "./cards.ts";

const REF = cardRef("00000000-0000-4000-8000-0000000000a1");
const LINK = "https://subkit.example.com/cockpit/chat/c1";
const OPTIONS = [
  { value: "weekly", label: "Weekly" },
  { value: "daily", label: "Daily" },
];
const sent: Array<{
  text: string;
  reply_markup?: { inline_keyboard: { callback_data?: string }[][] };
}> = [];
let server: ReturnType<typeof Bun.serve> | undefined;

beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (req) => {
      const body = await req.text();
      if (body) sent.push(JSON.parse(body));
      return Response.json({
        ok: true,
        result: { message_id: 1, date: 0, chat: { id: 5, type: "private" }, text: "" },
      });
    },
  });
});
afterAll(() => {
  server?.stop(true);
});

function sample(kind: CardView["kind"], overrides: Partial<CardView> = {}): CardView {
  const input =
    kind === "choice" || kind === "multi"
      ? { options: OPTIONS }
      : kind === "form"
        ? { fields: [{ name: "city", label: "City", type: "text", required: true }] }
        : {};
  return cardView({ kind, input, ...overrides });
}

function render(card: CardView, channel: MessagingChannel, locale: "de" | "en" = "en") {
  return renderCard(card, {
    channel,
    locale,
    decisions: SLACK_DECISION_COPY[locale],
    ref: REF,
    link: LINK,
    modals: channel === "slack",
  });
}

async function telegram(card: CardElement) {
  const adapter = createTelegramAdapter({
    botToken: "1:t",
    mode: "webhook",
    secretToken: "s",
    userName: "bot",
    apiUrl: `http://127.0.0.1:${server?.port}`,
  });
  sent.length = 0;
  await adapter.postMessage("telegram:5", { card });
  const request = sent[0];
  if (!request) throw new Error("telegram sent nothing");
  return request;
}

function buttons(card: CardElement) {
  return card.children.flatMap((child) =>
    child.type === "actions"
      ? child.children.flatMap((b) => (b.type === "button" ? [{ id: b.id, value: b.value }] : []))
      : [],
  );
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function graphemes(value: string): string[] {
  return Array.from(segmenter.segment(value), (part) => part.segment);
}

function collect(node: unknown, key: string, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const item of node) collect(item, key, out);
  else if (node && typeof node === "object")
    for (const [name, value] of Object.entries(node)) {
      if (name === key && typeof value === "string") out.push(value);
      collect(value, key, out);
    }
  return out;
}

async function platformButtons(card: CardView, channel: MessagingChannel): Promise<string[]> {
  const { element } = render(card, channel);
  if (channel === "telegram")
    return ((await telegram(element)).reply_markup?.inline_keyboard ?? [])
      .flat()
      .map((key) => (key as { text?: string }).text ?? "");
  if (channel === "slack") {
    const blocks = cardToBlockKit(JSON.parse(JSON.stringify(element)) as SlackCardElement);
    return collect(
      blocks.filter((block) => block.type === "actions"),
      "text",
    );
  }
  const google = cardToGoogleCard(element) as unknown;
  return collect(googleButtons(google), "text");
}

function googleButtons(node: unknown, out: unknown[] = []): unknown[] {
  if (Array.isArray(node)) for (const item of node) googleButtons(item, out);
  else if (node && typeof node === "object")
    for (const [name, value] of Object.entries(node)) {
      if (name === "buttons" && Array.isArray(value)) out.push(...value);
      else googleButtons(value, out);
    }
  return out;
}

async function platformText(card: CardView, channel: MessagingChannel): Promise<string> {
  const { element } = render(card, channel);
  if (channel === "telegram") return (await telegram(element)).text;
  if (channel === "slack")
    return JSON.stringify(
      cardToBlockKit(JSON.parse(JSON.stringify(element)) as SlackCardElement).filter(
        (block) => block.type !== "actions",
      ),
    );
  return JSON.stringify(collect(cardToGoogleCard(element), "text"));
}

describe("every engine card kind renders on every channel", () => {
  for (const kind of CHAT_CARD_KINDS) {
    test(`${kind} renders on Slack, Google Chat and Telegram with its question`, async () => {
      const card = sample(kind);
      const slack = render(card, "slack");
      const google = render(card, "gchat");
      const tg = render(card, "telegram");
      expect(
        JSON.stringify(
          cardToBlockKit(JSON.parse(JSON.stringify(slack.element)) as SlackCardElement),
        ),
      ).toContain("Send the weekly report?");
      expect(JSON.stringify(cardToGoogleCard(google.element))).toContain("Send the weekly report?");
      const request = await telegram(tg.element);
      expect(request.text).toContain("Send the weekly report?");
      for (const row of request.reply_markup?.inline_keyboard ?? [])
        for (const key of row)
          if (key.callback_data)
            expect(new TextEncoder().encode(key.callback_data).length).toBeLessThanOrEqual(64);
    });
  }
});

describe("approvals use the Chat SDK approval card", () => {
  test("an open confirm card carries approve and deny bound to the card ref", () => {
    const { element } = render(sample("confirm"), "slack");
    expect(buttons(element)).toEqual([
      { id: "approve", value: REF },
      { id: "deny", value: REF },
    ]);
    expect(JSON.stringify(element)).toContain(SLACK_DECISION_COPY.en.approve);
  });

  test("a settled confirm card shows the outcome and offers no buttons", () => {
    for (const [answer, line] of [
      [{ confirmed: true }, SLACK_DECISION_COPY.de.approve],
      [{ confirmed: false }, SLACK_DECISION_COPY.de.decline],
    ] as const) {
      const { element } = render(sample("confirm", { state: "fulfilled", answer }), "slack", "de");
      expect(buttons(element)).toEqual([]);
      expect(JSON.stringify(element)).toContain(line);
    }
    const expired = render(sample("confirm", { state: "expired" }), "telegram").element;
    expect(buttons(expired)).toEqual([]);
    expect(JSON.stringify(expired)).toContain(channelLabels("en").state.expired);
  });

  test("approve and deny decode to one answer for the act gate", async () => {
    const none = async () => [];
    expect(await decodeAnswer("approve", REF, none)).toEqual({
      kind: "act",
      ref: REF,
      action: "answer",
      output: { confirmed: true },
    });
    expect(await decodeAnswer("deny", REF, none)).toEqual({
      kind: "act",
      ref: REF,
      action: "answer",
      output: { confirmed: false },
    });
    expect(await decodeAnswer("approve", undefined, none)).toEqual({ kind: "unknown" });
  });
});

describe("choices, forms and fallbacks", () => {
  test("a choice maps option positions back to the stored values", async () => {
    const { element } = render(sample("choice"), "telegram");
    const ids = buttons(element).map((b) => b.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const choose = ids.find((id) => id.includes("choose"));
    if (!choose) throw new Error("no choose action");
    const choice = buttons(element).find((b) => b.id === choose);
    expect(await decodeAnswer(choose, choice?.value, async () => OPTIONS)).toEqual({
      kind: "act",
      ref: REF,
      action: "answer",
      output: { value: "weekly" },
    });
  });

  test("Slack forms open a modal built from the card fields; other channels link to the Cockpit", () => {
    const slack = render(sample("form"), "slack").element;
    expect(buttons(slack)).toContainEqual({ id: FORM_ACTION_ID, value: REF });
    const telegramCard = render(sample("form"), "telegram").element;
    expect(buttons(telegramCard)).toEqual([]);
    expect(JSON.stringify(telegramCard)).toContain(LINK);
    const modal = formModal(sample("form"), REF, channelLabels("en"));
    expect(modal.privateMetadata).toBe(REF);
    expect(JSON.stringify(modal)).toContain("City");
  });

  test("choice buttons are numbered in the order the card shows on every channel", async () => {
    const options = Array.from({ length: 7 }, (_, index) => ({
      value: `slot-${index}`,
      label: `Slot ${String.fromCharCode(65 + index)}`,
    }));
    const card = sample("choice", { input: { options } });
    const expected = options.map((option, index) => `${index + 1}. ${option.label}`);
    for (const channel of ["slack", "gchat", "telegram"] as const)
      expect((await platformButtons(card, channel)).slice(0, 7)).toEqual(expected);
  });

  test("each option's description shows under the question on every channel", async () => {
    const card = sample("choice", {
      input: {
        options: [
          { value: "mon", label: "Team sync", description: "Mon 10:00" },
          { value: "tue", label: "Team sync", description: "Tue 14:00" },
        ],
      },
    });
    for (const channel of ["slack", "gchat", "telegram"] as const) {
      const shown = await platformText(card, channel);
      expect(shown).toContain("Mon 10:00");
      expect(shown).toContain("Tue 14:00");
      expect(shown.indexOf("Mon 10:00")).toBeLessThan(shown.indexOf("Tue 14:00"));
    }
  });

  const CLUSTERS = {
    "family emoji": "👨‍👩‍👧‍👦",
    flag: "🇩🇪",
    "skin tone emoji": "👍🏽",
    "combining mark": "e\u0301",
  } as const;

  for (const [name, cluster] of Object.entries(CLUSTERS)) {
    for (const position of [59, 60]) {
      test(`a ${name} at grapheme ${position} of a long button is kept whole or dropped whole`, async () => {
        const filler = "a".repeat(position - 4);
        const label = `${filler}${cluster}bb`;
        const card = sample("choice", {
          input: {
            options: [
              { value: "long", label },
              { value: "short", label: "Short" },
            ],
          },
        });
        const full = `1. ${label}`;
        const expected = position === 59 ? `1. ${filler}${cluster}…` : `1. ${filler}…`;
        for (const channel of ["slack", "gchat", "telegram"] as const) {
          const [first] = await platformButtons(card, channel);
          expect(first).toBe(expected);
          expect(graphemes(first ?? "").length).toBeLessThanOrEqual(60);
          expect(graphemes(full).slice(0, 59).join("")).toStartWith(
            (first ?? "").replace(/…$/u, ""),
          );
        }
      });
    }
    test(`a button of exactly 60 graphemes ending in a ${name} stays whole`, async () => {
      const label = `${"a".repeat(56)}${cluster}`;
      const card = sample("choice", {
        input: {
          options: [
            { value: "long", label },
            { value: "short", label: "Short" },
          ],
        },
      });
      for (const channel of ["slack", "gchat", "telegram"] as const)
        expect((await platformButtons(card, channel))[0]).toBe(`1. ${label}`);
    });
  }

  test("a secret answer never reaches a channel", () => {
    const secret = "sk-live-never-in-chat";
    for (const channel of ["slack", "gchat", "telegram"] as const) {
      const card = sample("form", {
        state: "fulfilled",
        answer: { token: secret },
        payload: { token: secret },
      });
      expect(JSON.stringify(render(card, channel).element)).not.toContain(secret);
    }
  });
});
