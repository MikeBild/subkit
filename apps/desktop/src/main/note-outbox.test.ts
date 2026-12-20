import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMPTY_OUTBOX, enqueueNote, type Outbox } from "../shared/note-outbox.ts";
import { type IntakeNote, intakeNote } from "../shared/quick-capture-model.ts";
import { NoteOutboxFile, outboxSender } from "./note-outbox.ts";

const now = new Date("2026-12-20T10:00:00.000Z");
const note = (text: string, id: string) => intakeNote(text, now, id) as IntakeNote;

function memory(initial: Outbox, broken = () => false) {
  return {
    entries: initial,
    save(change: (outbox: Outbox) => Outbox) {
      if (broken()) return { ok: false as const, error: new Error("disk full") };
      this.entries = change(this.entries);
      return { ok: true as const };
    },
  };
}

describe("bug #1621: notes captured offline are delivered once after reconnecting", () => {
  test("sends every waiting note of the workspace once, in order, with its request id", async () => {
    const outbox = memory(
      enqueueNote(
        enqueueNote(enqueueNote(EMPTY_OUTBOX, "p-1", note("one", "r-1")), "p-2", note("x", "r-x")),
        "p-1",
        note("two", "r-2"),
      ),
    );
    const sent: string[] = [];
    const delivered: string[] = [];
    const send = outboxSender({
      outbox,
      target: () => ({
        owner: "p-1",
        createNote: async (body) => {
          sent.push(body.client_request_id);
          return `item-${body.client_request_id}`;
        },
      }),
      delivered: (itemId) => delivered.push(itemId),
      onError: () => {},
    });
    await Promise.all([send(), send()]);
    await send();
    expect(sent).toEqual(["r-1", "r-2"]);
    expect(delivered).toEqual(["item-r-1", "item-r-2"]);
    expect(outbox.entries.map((entry) => entry.note.client_request_id)).toEqual(["r-x"]);
  });

  test("a failed delivery keeps the note and the rest for the next reconnect", async () => {
    const outbox = memory(
      enqueueNote(enqueueNote(EMPTY_OUTBOX, "p-1", note("one", "r-1")), "p-1", note("two", "r-2")),
    );
    const errors: unknown[] = [];
    let up = false;
    const sent: string[] = [];
    const send = outboxSender({
      outbox,
      target: () => ({
        owner: "p-1",
        createNote: async (body) => {
          sent.push(body.client_request_id);
          if (!up) throw new TypeError("fetch failed");
          return "item";
        },
      }),
      delivered: () => {},
      onError: (error) => errors.push(error),
    });
    await send();
    expect(errors).toHaveLength(1);
    expect(outbox.entries).toHaveLength(2);
    up = true;
    await send();
    expect(sent).toEqual(["r-1", "r-1", "r-2"]);
    expect(outbox.entries).toEqual([]);
  });

  test("nothing is sent while the workspace is unreachable", async () => {
    const outbox = memory(enqueueNote(EMPTY_OUTBOX, "p-1", note("one", "r-1")));
    const send = outboxSender({
      outbox,
      target: () => null,
      delivered: () => {},
      onError: () => {},
    });
    await send();
    expect(outbox.entries).toHaveLength(1);
  });
});

test("bug #1621: a delivered note that cannot be removed from disk stops the run instead of resending", async () => {
  let broken = false;
  const outbox = memory(
    enqueueNote(enqueueNote(EMPTY_OUTBOX, "p-1", note("one", "r-1")), "p-1", note("two", "r-2")),
    () => broken,
  );
  const sent: string[] = [];
  const errors: unknown[] = [];
  const send = outboxSender({
    outbox,
    target: () => ({
      owner: "p-1",
      createNote: async (body) => {
        sent.push(body.client_request_id);
        broken = true;
        return "item";
      },
    }),
    delivered: () => {},
    onError: (error) => errors.push(error),
  });
  await send();
  expect(sent).toEqual(["r-1"]);
  expect(errors).toHaveLength(1);
});

describe("bug #1621: the outbox survives a restart", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test("a queued note is read back from disk by the next app start", () => {
    const dir = mkdtempSync(join(tmpdir(), "outbox-"));
    dirs.push(dir);
    const path = join(dir, "quick-notes.json");
    const first = new NoteOutboxFile(path);
    first.load();
    expect(first.entries).toEqual([]);
    expect(first.save((outbox) => enqueueNote(outbox, "p-1", note("kept", "r-1")))).toEqual({
      ok: true,
    });
    const second = new NoteOutboxFile(path);
    second.load();
    expect(second.entries).toEqual(first.entries);
    expect(second.entries[0]?.note.body).toBe("kept");
  });

  test("a note that cannot be written is not reported as saved and stays out of the outbox", () => {
    const dir = mkdtempSync(join(tmpdir(), "outbox-"));
    dirs.push(dir);
    writeFileSync(join(dir, "file"), "not a directory");
    const path = join(dir, "file", "quick-notes.json");
    const outbox = new NoteOutboxFile(path);
    outbox.load();
    const saved = outbox.save((entries) => enqueueNote(entries, "p-1", note("lost", "r-1")));
    expect(saved.ok).toBe(false);
    expect(outbox.entries).toEqual([]);
  });
});

test("bug #1621: a reconnect during a delivery retries the note once the attempt settles", async () => {
  const outbox = memory(enqueueNote(EMPTY_OUTBOX, "p-1", note("one", "r-1")));
  const sent: string[] = [];
  let failFirst: (error: Error) => void = () => {};
  const send = outboxSender({
    outbox,
    target: () => ({
      owner: "p-1",
      createNote: (body) => {
        sent.push(body.client_request_id);
        if (sent.length === 1)
          return new Promise<string>((_, reject) => {
            failFirst = reject;
          });
        return Promise.resolve("item");
      },
    }),
    delivered: () => {},
    onError: () => {},
  });
  const first = send();
  const second = send();
  failFirst(new TypeError("fetch failed"));
  await Promise.all([first, second]);
  expect(sent).toEqual(["r-1", "r-1"]);
  expect(outbox.entries).toEqual([]);
  await send();
  expect(sent).toEqual(["r-1", "r-1"]);
});
