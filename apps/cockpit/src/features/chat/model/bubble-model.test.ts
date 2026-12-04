import { describe, expect, test } from "bun:test";
import { answerPhase, bubbleContinues, bubbleSide, previousSides } from "./bubble-model";

describe("chat bubbles", () => {
  test("your messages are answers on the right, SubKit's sit left", () => {
    expect(bubbleSide("user")).toBe("answer");
    expect(bubbleSide("assistant")).toBe("subkit");
    expect(bubbleSide("system")).toBe("system");
    expect(bubbleSide("tool")).toBe("system");
  });

  test("a bubble continues the one above from the same side", () => {
    expect(bubbleContinues(null, "subkit")).toBe(false);
    expect(bubbleContinues("subkit", "subkit")).toBe(true);
    expect(bubbleContinues("answer", "answer")).toBe(true);
    expect(bubbleContinues("answer", "subkit")).toBe(false);
  });

  test("system lines never merge into a run", () => {
    expect(bubbleContinues("system", "system")).toBe(false);
  });

  test("each message knows the side above it", () => {
    const spoke = (role: string) => ({ role, spoke: true });
    expect(previousSides(["user", "assistant", "assistant", "user"].map(spoke))).toEqual([
      null,
      "answer",
      "subkit",
      "subkit",
    ]);
    expect(previousSides([])).toEqual([]);
  });

  test("a message with only a card above keeps the SubKit mark", () => {
    expect(
      previousSides([
        { role: "assistant", spoke: false },
        { role: "assistant", spoke: true },
      ]),
    ).toEqual([null, null]);
  });
});

describe("answer start", () => {
  test("nothing shows before you send", () => {
    expect(answerPhase({ streamedText: "", openCalls: 0 })).toBe("none");
  });

  test("a sent message shows no empty bubble before the first token", () => {
    expect(answerPhase({ streamedText: "", openCalls: 0 })).toBe("none");
  });

  test("a running tool shows its own line, no bubble", () => {
    expect(answerPhase({ streamedText: "", openCalls: 1 })).toBe("none");
  });

  test("the first token switches to the streamed text", () => {
    expect(answerPhase({ streamedText: "Hi", openCalls: 0 })).toBe("streaming");
  });

  test("a tool call after the first words keeps the text and stops the caret", () => {
    expect(answerPhase({ streamedText: "Hi", openCalls: 2 })).toBe("paused");
  });
});
