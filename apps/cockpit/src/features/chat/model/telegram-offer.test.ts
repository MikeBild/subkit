import { expect, test } from "bun:test";
import { TELEGRAM_OFFER_DONE, telegramOfferTask } from "./telegram-offer";

const once = { id: "t1", source_message_id: "m1", schedule_cron: null, schedule_run_at: null };
const daily = { id: "t2", source_message_id: "m2", schedule_cron: "0 7 * * *" };
const weekly = { id: "t3", source_message_id: "m3", schedule_cron: "0 7 * * 1" };

test("the offer belongs to the first task with a schedule and to no other", () => {
  expect(telegramOfferTask([once], null)).toBeNull();
  expect(telegramOfferTask([once, daily, weekly], null)).toEqual({ id: "t2", messageId: "m2" });
  expect(telegramOfferTask([daily], "t2")).toEqual({ id: "t2", messageId: "m2" });
  expect(telegramOfferTask([weekly], "t2")).toBeNull();
});

test("after it was dismissed or followed it never comes back", () => {
  expect(telegramOfferTask([daily], TELEGRAM_OFFER_DONE)).toBeNull();
});
