import { expect, test } from "bun:test";
import { isLiveUrl, LIVE_URL } from "./live-ipc.ts";

test("only the overlay page of the app counts as a live address", () => {
  expect(isLiveUrl(LIVE_URL)).toBe(true);
  expect(isLiveUrl("subkit-app://shell/index.html")).toBe(false);
  expect(isLiveUrl("https://example.org/live.html")).toBe(false);
});
