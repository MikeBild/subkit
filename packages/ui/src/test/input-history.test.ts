import { describe, expect, test } from "bun:test";
import {
  caretOnFirstLine,
  caretOnLastLine,
  HISTORY_IDLE,
  HISTORY_LIMIT,
  HISTORY_TEXT_MAX,
  type HistoryCursor,
  type HistoryKeyInput,
  historyBrowsing,
  historyKey,
  mergeHistory,
  parseHistory,
  pushHistory,
} from "@ui/lib/input-history";

const ENTRIES = ["third", "second", "first"];

function press(
  cursor: HistoryCursor,
  key: string,
  value: string,
  over: Partial<HistoryKeyInput> = {},
  entries: readonly string[] = ENTRIES,
) {
  return historyKey(cursor, entries, {
    key,
    value,
    selectionStart: value.length,
    selectionEnd: value.length,
    modified: false,
    composing: false,
    blocked: false,
    ...over,
  });
}

describe("history walking", () => {
  test("↑ walks back from the newest entry and ↓ walks forward to the draft", () => {
    const one = press(HISTORY_IDLE, "ArrowUp", "half typed", {
      selectionStart: 0,
      selectionEnd: 0,
    });
    expect(one?.value).toBe("third");
    const two = press(one?.cursor ?? HISTORY_IDLE, "ArrowUp", "third");
    expect(two?.value).toBe("second");
    const three = press(two?.cursor ?? HISTORY_IDLE, "ArrowUp", "second");
    expect(three?.value).toBe("first");
    expect(press(three?.cursor ?? HISTORY_IDLE, "ArrowUp", "first")).toBeNull();
    const back = press(three?.cursor ?? HISTORY_IDLE, "ArrowDown", "first");
    expect(back?.value).toBe("second");
    const newest = press(back?.cursor ?? HISTORY_IDLE, "ArrowDown", "second");
    expect(newest?.value).toBe("third");
    const draft = press(newest?.cursor ?? HISTORY_IDLE, "ArrowDown", "third");
    expect(draft).toEqual({ cursor: HISTORY_IDLE, value: "half typed" });
  });

  test("Esc while browsing restores the draft, outside browsing it does nothing", () => {
    const up = press(HISTORY_IDLE, "ArrowUp", "");
    const twice = press(up?.cursor ?? HISTORY_IDLE, "ArrowUp", "third");
    expect(press(twice?.cursor ?? HISTORY_IDLE, "Escape", "second")).toEqual({
      cursor: HISTORY_IDLE,
      value: "",
    });
    expect(press(HISTORY_IDLE, "Escape", "")).toBeNull();
  });

  test("editing a recalled entry turns it into the draft without changing history", () => {
    const up = press(HISTORY_IDLE, "ArrowUp", "draft");
    const cursor = up?.cursor ?? HISTORY_IDLE;
    expect(historyBrowsing(cursor, "third")).toBe(true);
    expect(historyBrowsing(cursor, "third!")).toBe(false);
    expect(press(cursor, "ArrowDown", "third!")).toBeNull();
    expect(press(cursor, "Escape", "third!")).toBeNull();
    const again = press(cursor, "ArrowUp", "third!");
    expect(again?.value).toBe("third");
    expect(again?.cursor.draft).toBe("third!");
    expect(ENTRIES).toEqual(["third", "second", "first"]);
  });

  test("↓ outside browsing keeps the native caret move", () => {
    expect(press(HISTORY_IDLE, "ArrowDown", "")).toBeNull();
  });

  test("an empty history or a draft equal to the only entry leaves ↑ alone", () => {
    expect(press(HISTORY_IDLE, "ArrowUp", "", {}, [])).toBeNull();
    expect(press(HISTORY_IDLE, "ArrowUp", "only", {}, ["only"])).toBeNull();
    expect(press(HISTORY_IDLE, "ArrowUp", "third")?.value).toBe("second");
  });

  test("a popup, IME composition or modifier key leaves the keys alone", () => {
    expect(press(HISTORY_IDLE, "ArrowUp", "", { blocked: true })).toBeNull();
    expect(press(HISTORY_IDLE, "ArrowUp", "", { composing: true })).toBeNull();
    for (const key of ["ArrowUp", "ArrowDown", "Escape"]) {
      const up = press(HISTORY_IDLE, "ArrowUp", "");
      expect(press(up?.cursor ?? HISTORY_IDLE, key, "third", { modified: true })).toBeNull();
      expect(press(up?.cursor ?? HISTORY_IDLE, key, "third", { blocked: true })).toBeNull();
    }
  });

  test("↑ recalls only from the first line and ↓ walks only from the last line", () => {
    const text = "line one\nline two";
    expect(press(HISTORY_IDLE, "ArrowUp", text)).toBeNull();
    expect(
      press(HISTORY_IDLE, "ArrowUp", text, { selectionStart: 3, selectionEnd: 3 })?.value,
    ).toBe("third");
    expect(
      press(HISTORY_IDLE, "ArrowUp", "abc", { selectionStart: 0, selectionEnd: 2 }),
    ).toBeNull();
    const multi = ["a\nb", "c"];
    const up = press(HISTORY_IDLE, "ArrowUp", "", {}, multi);
    expect(up?.value).toBe("a\nb");
    const cursor = up?.cursor ?? HISTORY_IDLE;
    expect(press(cursor, "ArrowUp", "a\nb", {}, multi)).toBeNull();
    expect(
      press(cursor, "ArrowUp", "a\nb", { selectionStart: 1, selectionEnd: 1 }, multi)?.value,
    ).toBe("c");
    expect(
      press(cursor, "ArrowDown", "a\nb", { selectionStart: 0, selectionEnd: 0 }, multi),
    ).toBeNull();
    expect(press(cursor, "ArrowDown", "a\nb", {}, multi)?.value).toBe("");
  });

  test("caret line rules need a collapsed selection", () => {
    expect(caretOnFirstLine("", 0, 0)).toBe(true);
    expect(caretOnFirstLine("a\nb", 2, 2)).toBe(false);
    expect(caretOnFirstLine("ab", 0, 1)).toBe(false);
    expect(caretOnLastLine("a\nb", 2, 2)).toBe(true);
    expect(caretOnLastLine("a\nb", 1, 1)).toBe(false);
  });
});

describe("history entries", () => {
  test("push trims, puts the newest first, drops duplicates and keeps the limit", () => {
    let entries = pushHistory([], "  hello ", 1);
    entries = pushHistory(entries, "world", 2);
    entries = pushHistory(entries, "hello", 3);
    expect(entries).toEqual([
      { text: "hello", at: 3 },
      { text: "world", at: 2 },
    ]);
    expect(pushHistory(entries, "   ", 4)).toEqual(entries);
    expect(pushHistory(entries, "x".repeat(HISTORY_TEXT_MAX + 1), 4)).toEqual(entries);
    const many = Array.from({ length: 80 }, (_, index) => index).reduce(
      (list, index) => pushHistory(list, `m${index}`, index),
      [] as ReturnType<typeof pushHistory>,
    );
    expect(many).toHaveLength(HISTORY_LIMIT);
    expect(many[0]?.text).toBe("m79");
  });

  test("merge orders by time and keeps a message present in both sources once", () => {
    const transcript = [
      { text: "shared", at: 20 },
      { text: "only here", at: 10 },
    ];
    const stored = [
      { text: "shared", at: 21 },
      { text: "elsewhere", at: 30 },
      { text: "old", at: 1 },
    ];
    expect(mergeHistory([transcript, stored])).toEqual(["elsewhere", "shared", "only here", "old"]);
    expect(mergeHistory([transcript, stored], 2)).toEqual(["elsewhere", "shared"]);
  });

  test("parse accepts only well-formed entries and survives broken storage", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory("{broken")).toEqual([]);
    expect(parseHistory('{"text":"a"}')).toEqual([]);
    expect(
      parseHistory(
        JSON.stringify([{ text: "a", at: 1, extra: true }, { text: 2 }, { text: " ", at: 2 }]),
      ),
    ).toEqual([{ text: "a", at: 1 }]);
  });
});
