import { expect, test } from "bun:test";
import {
  // @ts-expect-error Journey verdict is JavaScript.
  goneView,
  // @ts-expect-error Journey verdict is JavaScript.
  retiringView,
} from "../exploratory/workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit/decide.mjs";

test("retiring-to-gone journey requires the Inbox retirement sentence and badge", () => {
  const view = (text: string) => retiringView({ text }, "en", "2028-03-10T00:00:00Z");
  const sentence = "Retires on Mar 10, 2028 – update now.";
  expect(view(`${sentence}\nRetirement announced`)).toEqual({
    listed: true,
    reason: true,
    badge: true,
    gone_wording: false,
  });
  expect(view("Endpoint retires on Mar 10, 2028\nRetirement announced").reason).toBe(false);
  expect(view(sentence).badge).toBe(false);
  expect(view(`${sentence}\nEndpoint gone`).gone_wording).toBe(true);
  expect(goneView({ text: "The endpoint no longer exists\nEndpoint gone" }, "en")).toEqual({
    listed: true,
    reason: true,
    badge: true,
    retiring_badge: false,
  });
});
