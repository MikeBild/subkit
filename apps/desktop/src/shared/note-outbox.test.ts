import { describe, expect, test } from "bun:test";
import {
  dropOwners,
  EMPTY_OUTBOX,
  endedOwners,
  enqueueNote,
  noteDelivered,
  outboxOwner,
  parseOutbox,
  waitingFor,
} from "./note-outbox.ts";
import {
  activeProfile,
  emptyStore,
  removeProfile,
  type StoreData,
  signOutProfile,
  upsertProfile,
} from "./profiles.ts";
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

const ORIGIN = "https://test.invalid";

function signedIn(data: StoreData, installationId: string, cockpitPath: string): StoreData {
  const next = upsertProfile(data, ORIGIN, { installationId, cockpitPath });
  return { ...next, activeProfileId: next.profiles[0]?.id ?? null };
}

describe("bug #1621: a waiting note belongs to the sign-in that captured it", () => {
  test("another sign-in on the same server is another owner", () => {
    const first = signedIn(emptyStore(), "installation-a", "/a");
    const owner = outboxOwner(activeProfile(first));
    expect(owner).not.toBeNull();
    const signedOut = signOutProfile(first, activeProfile(first)?.id ?? "");
    expect(outboxOwner(activeProfile(signedOut))).toBeNull();
    const second = signedIn(signedOut, "installation-b", "/b");
    expect(outboxOwner(activeProfile(second))).not.toBeNull();
    expect(outboxOwner(activeProfile(second))).not.toBe(owner);
  });

  test("notes of a sign-out, revocation or removed server are discarded", () => {
    const data = signedIn(emptyStore(), "installation-a", "/a");
    const owner = outboxOwner(activeProfile(data)) ?? "";
    const outbox = enqueueNote(EMPTY_OUTBOX, owner, note("one", "r-1"));
    const left = (after: typeof data) => dropOwners(outbox, endedOwners(data, after));
    expect(left(data)).toBe(outbox);
    expect(dropOwners(outbox, endedOwners(emptyStore(), emptyStore()))).toBe(outbox);
    const profileId = activeProfile(data)?.id ?? "";
    expect(left(signOutProfile(data, profileId))).toEqual([]);
    expect(left(removeProfile(data, profileId))).toEqual([]);
    const again = signedIn(removeProfile(data, profileId), "installation-b", "/b");
    expect(left(again)).toEqual([]);
  });
});
