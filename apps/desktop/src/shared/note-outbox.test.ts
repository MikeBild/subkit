import { describe, expect, test } from "bun:test";
import {
  EMPTY_OUTBOX,
  enqueueNote,
  noteDelivered,
  parseOutbox,
  waitingFor,
} from "./note-outbox.ts";
import { type IntakeNote, intakeNote } from "./quick-capture-model.ts";

const now = new Date("2026-12-20T10:00:00.000Z");
const note = (text: string, id: string) => intakeNote(text, now, id) as IntakeNote;

describe("bug #1621: quick notes captured offline wait in an outbox", () => {
  test("queues a note once per request id and keeps the order", () => {
    const one = enqueueNote(EMPTY_OUTBOX, "p-1", note("first", "r-1"));
    const two = enqueueNote(one, "p-1", note("second", "r-2"));
    expect(enqueueNote(two, "p-1", note("first", "r-1"))).toBe(two);
    expect(waitingFor(two, "p-1").map((entry) => entry.note.body)).toEqual(["first", "second"]);
  });

  test("a delivered note leaves the outbox, the others keep waiting", () => {
    const outbox = enqueueNote(
      enqueueNote(EMPTY_OUTBOX, "p-1", note("first", "r-1")),
      "p-1",
      note("second", "r-2"),
    );
    const left = noteDelivered(outbox, "r-1");
    expect(waitingFor(left, "p-1").map((entry) => entry.note.client_request_id)).toEqual(["r-2"]);
    expect(noteDelivered(left, "unknown")).toBe(left);
  });

  test("notes wait for the workspace they were captured in", () => {
    const outbox = enqueueNote(
      enqueueNote(EMPTY_OUTBOX, "p-1", note("mine", "r-1")),
      "p-2",
      note("other", "r-2"),
    );
    expect(waitingFor(outbox, "p-1")).toHaveLength(1);
    expect(waitingFor(outbox, "p-2")[0]?.note.body).toBe("other");
    expect(waitingFor(outbox, null)).toEqual([]);
  });

  test("reads back what it wrote and drops anything malformed", () => {
    const outbox = enqueueNote(EMPTY_OUTBOX, "p-1", note("kept", "r-1"));
    expect(parseOutbox(JSON.parse(JSON.stringify(outbox)))).toEqual(outbox);
    expect(parseOutbox(null)).toEqual([]);
    expect(parseOutbox({ notes: [] })).toEqual([]);
    expect(
      parseOutbox([
        { profileId: "p-1", note: { client_request_id: "r-1", title: "t" } },
        { profileId: 3, note: note("x", "r-2") },
        "junk",
        ...outbox,
      ]),
    ).toEqual(outbox);
  });
});
