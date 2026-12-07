import { describe, expect, test } from "bun:test";
import {
  chatClock,
  chatDate,
  chatDayKey,
  chatDayKind,
  chatStamp,
  chatTimeMarks,
  validTimeZone,
} from "@ui/lib/chat-time";

const plain = (text: string) => text.replace(/\s/g, " ");

describe("chat time formatting", () => {
  test("the clock follows the time zone, not the host", () => {
    const at = "2026-12-05T10:28:00Z";
    expect(chatClock(at, "de-DE", "Europe/Berlin")).toBe("11:28");
    expect(chatClock(at, "de-DE", "America/New_York")).toBe("05:28");
    expect(plain(chatClock(at, "en-US", "America/New_York"))).toBe("5:28 AM");
    expect(chatClock(at, "de-DE", "Asia/Tokyo")).toBe("19:28");
  });

  test("Berlin spring-forward and fall-back keep the wall clock and the zone name right", () => {
    expect(chatClock("2026-03-29T00:30:00Z", "de-DE", "Europe/Berlin")).toBe("01:30");
    expect(chatClock("2026-03-29T01:30:00Z", "de-DE", "Europe/Berlin")).toBe("03:30");
    expect(chatStamp("2026-03-29T00:30:00Z", "de-DE", "Europe/Berlin")).toContain("MEZ");
    expect(chatStamp("2026-03-29T01:30:00Z", "de-DE", "Europe/Berlin")).toContain("MESZ");
    expect(chatClock("2026-10-25T00:30:00Z", "de-DE", "Europe/Berlin")).toBe("02:30");
    expect(chatClock("2026-10-25T01:30:00Z", "de-DE", "Europe/Berlin")).toBe("02:30");
    expect(chatStamp("2026-10-25T00:30:00Z", "de-DE", "Europe/Berlin")).toContain("MESZ");
    expect(chatStamp("2026-10-25T01:30:00Z", "de-DE", "Europe/Berlin")).toContain("MEZ");
  });

  test("New York daylight saving start skips the 2 o'clock hour", () => {
    expect(plain(chatClock("2026-03-08T06:30:00Z", "en-US", "America/New_York"))).toBe("1:30 AM");
    expect(plain(chatClock("2026-03-08T07:30:00Z", "en-US", "America/New_York"))).toBe("3:30 AM");
    expect(chatStamp("2026-03-08T06:30:00Z", "en-US", "America/New_York")).toContain("EST");
    expect(chatStamp("2026-03-08T07:30:00Z", "en-US", "America/New_York")).toContain("EDT");
  });

  test("the date reads as weekday, day, month and year in each language", () => {
    expect(chatDate("2026-12-04T12:00:00Z", "de-DE", "Europe/Berlin")).toBe("Fr., 4. Dez. 2026");
    expect(chatDate("2026-12-04T12:00:00Z", "en-US", "Europe/Berlin")).toBe("Fri, Dec 4, 2026");
  });

  test("the full stamp names the weekday, the date, the time and the zone", () => {
    const stamp = plain(chatStamp("2026-12-05T10:28:00Z", "de-DE", "Europe/Berlin"));
    expect(stamp).toContain("Samstag");
    expect(stamp).toContain("5. Dezember 2026");
    expect(stamp).toContain("11:28");
    expect(stamp).toContain("MEZ");
  });

  test("a missing or broken instant formats to nothing", () => {
    expect(chatClock("nope", "de-DE", "Europe/Berlin")).toBe("");
    expect(chatDate("nope", "de-DE", "Europe/Berlin")).toBe("");
    expect(chatStamp("nope", "de-DE", "Europe/Berlin")).toBe("");
    expect(chatDayKey("nope", "Europe/Berlin")).toBe("");
  });

  test("only real IANA zones count as valid", () => {
    expect(validTimeZone("Europe/Berlin")).toBe(true);
    expect(validTimeZone("Mars/Olympus")).toBe(false);
    expect(validTimeZone("")).toBe(false);
    expect(validTimeZone(null)).toBe(false);
  });
});

describe("chat day", () => {
  test("one instant falls on different days in different zones", () => {
    const at = "2026-12-05T23:30:00Z";
    expect(chatDayKey(at, "America/New_York")).toBe("2026-12-05");
    expect(chatDayKey(at, "Europe/Berlin")).toBe("2026-12-06");
    expect(chatDayKey(at, "Asia/Tokyo")).toBe("2026-12-06");
  });

  test("today and yesterday are calendar days in the zone", () => {
    const now = Date.parse("2026-12-05T23:30:00Z");
    expect(chatDayKind("2026-12-05T10:00:00Z", now, "America/New_York")).toBe("today");
    expect(chatDayKind("2026-12-05T10:00:00Z", now, "Europe/Berlin")).toBe("yesterday");
    expect(chatDayKind("2026-12-05T10:00:00Z", now, "Asia/Tokyo")).toBe("yesterday");
    expect(chatDayKind("2026-12-04T10:00:00Z", now, "Asia/Tokyo")).toBe("date");
  });

  test("yesterday holds on the morning after the clocks spring forward", () => {
    const now = Date.parse("2026-03-29T22:30:00Z");
    expect(chatDayKey(new Date(now).toISOString(), "Europe/Berlin")).toBe("2026-03-30");
    expect(chatDayKind("2026-03-28T23:30:00Z", now, "Europe/Berlin")).toBe("yesterday");
    expect(chatDayKind("2026-03-28T22:30:00Z", now, "Europe/Berlin")).toBe("date");
  });

  test("yesterday crosses a month and a year boundary", () => {
    const now = Date.parse("2027-01-01T10:00:00Z");
    expect(chatDayKind("2026-12-31T10:00:00Z", now, "Europe/Berlin")).toBe("yesterday");
  });
});

describe("chat time marks", () => {
  const zone = "Europe/Berlin";

  test("consecutive messages of one side within five minutes share one time", () => {
    const marks = chatTimeMarks(
      [
        { at: "2026-12-05T10:00:00Z", side: "answer" },
        { at: "2026-12-05T10:02:00Z", side: "answer" },
        { at: "2026-12-05T10:04:00Z", side: "answer" },
      ],
      zone,
    );
    expect(marks.map((mark) => mark.time)).toEqual([true, false, false]);
    expect(marks.map((mark) => mark.day)).toEqual([true, false, false]);
  });

  test("a side change or a pause longer than the window shows the time again", () => {
    const marks = chatTimeMarks(
      [
        { at: "2026-12-05T10:00:00Z", side: "answer" },
        { at: "2026-12-05T10:00:30Z", side: "subkit" },
        { at: "2026-12-05T10:03:00Z", side: "subkit" },
        { at: "2026-12-05T10:06:00Z", side: "subkit" },
      ],
      zone,
    );
    expect(marks.map((mark) => mark.time)).toEqual([true, true, false, true]);
  });

  test("midnight in the zone starts a new day, even inside the window", () => {
    const entries = [
      { at: "2026-12-05T22:58:00Z", side: "answer" },
      { at: "2026-12-05T23:01:00Z", side: "answer" },
    ] as const;
    expect(chatTimeMarks(entries, "Europe/Berlin")).toEqual([
      { day: true, time: true },
      { day: true, time: true },
    ]);
    expect(chatTimeMarks(entries, "America/New_York")).toEqual([
      { day: true, time: true },
      { day: false, time: false },
    ]);
  });

  test("an entry without a readable instant gets no mark and does not break the group", () => {
    const marks = chatTimeMarks(
      [
        { at: "2026-12-05T10:00:00Z", side: "subkit" },
        { at: "", side: "subkit" },
        { at: "2026-12-05T10:01:00Z", side: "subkit" },
      ],
      zone,
    );
    expect(marks).toEqual([
      { day: true, time: true },
      { day: false, time: false },
      { day: false, time: false },
    ]);
  });
});
