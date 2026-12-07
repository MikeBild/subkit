import { describe, expect, test } from "bun:test";
import { transcriptTimeMarks } from "./timestamps";

const ZONE = "Europe/Berlin";

describe("transcript time marks", () => {
  test("a hidden message neither shows a time nor splits a group", () => {
    const marks = transcriptTimeMarks(
      [
        { at: "2026-12-05T10:00:00Z", role: "user", shown: true },
        { at: "2026-12-05T10:00:10Z", role: "assistant", shown: false },
        { at: "2026-12-05T10:01:00Z", role: "user", shown: true },
      ],
      ZONE,
    );
    expect(marks).toEqual([
      { day: true, time: true },
      { day: false, time: false },
      { day: false, time: false },
    ]);
  });

  test("the answer after a question shows its own time", () => {
    const marks = transcriptTimeMarks(
      [
        { at: "2026-12-05T10:00:00Z", role: "user", shown: true },
        { at: "2026-12-05T10:00:20Z", role: "assistant", shown: true },
        { at: "2026-12-05T10:01:00Z", role: "assistant", shown: true },
      ],
      ZONE,
    );
    expect(marks.map((mark) => mark.time)).toEqual([true, true, false]);
  });

  test("an item without a time yet shows no mark", () => {
    const marks = transcriptTimeMarks(
      [
        { at: "2026-12-05T10:00:00Z", role: "assistant", shown: true },
        { at: "2026-12-05T10:02:00Z", role: "assistant", shown: true },
        { at: null, role: "assistant", shown: true },
      ],
      ZONE,
    );
    expect(marks.at(-1)).toEqual({ day: false, time: false });
  });

  test("a conversation that spans midnight in the person's zone gets a day separator", () => {
    const items = [
      { at: "2026-12-04T22:50:00Z", role: "user", shown: true },
      { at: "2026-12-04T23:20:00Z", role: "assistant", shown: true },
    ];
    expect(transcriptTimeMarks(items, ZONE).map((mark) => mark.day)).toEqual([true, true]);
    expect(transcriptTimeMarks(items, "America/New_York").map((mark) => mark.day)).toEqual([
      true,
      false,
    ]);
  });
});
