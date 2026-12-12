import { describe, expect, test } from "bun:test";
import { queueReducer, readyToSend } from "./queue";

const turn = (message: string, trayIds: string[] = []) => ({ message, references: [], trayIds });

describe("message queue while a turn runs", () => {
  test("queues one message, adds a second one to it and empties on remove", () => {
    const first = queueReducer(null, { type: "queue", turn: turn("First this", ["a"]) });
    const both = queueReducer(first, { type: "queue", turn: turn("Then that", ["a", "b"]) });
    expect(both).toEqual({
      message: "First this\n\nThen that",
      references: [],
      trayIds: ["a", "b"],
    });
    expect(queueReducer(both, { type: "remove" })).toBeNull();
  });

  test("sends only after the turn ends, and taking it leaves nothing to send twice", () => {
    const queued = queueReducer(null, { type: "queue", turn: turn("Go on") });
    expect(readyToSend(queued, true)).toBe(false);
    expect(readyToSend(queued, false)).toBe(true);
    const taken = queueReducer(queued, { type: "take" });
    expect(readyToSend(taken, false)).toBe(false);
  });
});
