import { describe, expect, test } from "bun:test";
import {
  canSend,
  canSubmit,
  INITIAL_CAPTURE,
  intakeHref,
  intakeNote,
  modifierLabel,
  NOTE_MAX_CHARS,
  newCapture,
  noteTitle,
  reduceCapture,
  shortcutLabel,
} from "./quick-capture-model.ts";

describe("quick capture state", () => {
  test("editing → sending → sent, and a failure keeps the text for another try", () => {
    const sending = reduceCapture(INITIAL_CAPTURE, { type: "send" });
    expect(sending.phase).toBe("sending");
    expect(reduceCapture(sending, { type: "send" })).toBe(sending);
    expect(reduceCapture(sending, { type: "sent", itemId: "i-1" })).toEqual({
      phase: "sent",
      itemId: "i-1",
      id: INITIAL_CAPTURE.id,
    });
    const failed = reduceCapture(sending, { type: "failed" });
    expect(failed.phase).toBe("failed");
    expect(reduceCapture(failed, { type: "send" }).phase).toBe("sending");
    expect(reduceCapture(failed, { type: "reset" })).toEqual(INITIAL_CAPTURE);
  });

  test("ignores late answers outside of sending", () => {
    expect(reduceCapture(INITIAL_CAPTURE, { type: "sent", itemId: "x" })).toBe(INITIAL_CAPTURE);
    expect(reduceCapture(INITIAL_CAPTURE, { type: "failed" })).toBe(INITIAL_CAPTURE);
  });

  test("sends only text and not twice", () => {
    expect(canSend("  ", "editing")).toBe(false);
    expect(canSend("Idee", "editing")).toBe(true);
    expect(canSend("Idee", "sending")).toBe(false);
    expect(canSend("x".repeat(NOTE_MAX_CHARS + 1), "editing")).toBe(false);
  });

  test("bug #1621: a note captured offline is queued instead of refused", () => {
    const sending = reduceCapture(INITIAL_CAPTURE, { type: "send" });
    expect(reduceCapture(sending, { type: "queued" })).toEqual({
      phase: "queued",
      itemId: null,
      id: INITIAL_CAPTURE.id,
    });
    expect(reduceCapture(INITIAL_CAPTURE, { type: "queued" })).toBe(INITIAL_CAPTURE);
  });

  test("bug #1621: a queued or sent draft cannot be sent again until a new capture begins", () => {
    expect(canSend("Idee", "queued")).toBe(false);
    expect(canSend("Idee", "sent")).toBe(false);
    expect(canSend("Idee", "failed")).toBe(true);
    expect(canSend("Idee", reduceCapture(INITIAL_CAPTURE, { type: "reset" }).phase)).toBe(true);
  });

  test("bug #1621: every capture has its own id and keeps it while it is sent", () => {
    const sending = reduceCapture(INITIAL_CAPTURE, { type: "send" });
    const queued = reduceCapture(sending, { type: "queued" });
    expect(queued.id).toBe(INITIAL_CAPTURE.id);
    const next = newCapture(queued);
    expect(next).toEqual({ phase: "editing", itemId: null, id: INITIAL_CAPTURE.id + 1 });
    expect(newCapture(next).id).toBe(next.id + 1);
  });

  test("bug #1621: a send that ended with the sign-in is not saved and cannot be sent again", () => {
    const sending = reduceCapture(INITIAL_CAPTURE, { type: "send" });
    const out = reduceCapture(sending, { type: "signedOut" });
    expect(out.phase).toBe("signedOut");
    expect(canSend("Idee", out.phase)).toBe(false);
    expect(reduceCapture(INITIAL_CAPTURE, { type: "signedOut" })).toBe(INITIAL_CAPTURE);
  });

  test("bug #1621: a note that could not be saved keeps the draft for another try", () => {
    const sending = reduceCapture(INITIAL_CAPTURE, { type: "send" });
    const unsaved = reduceCapture(sending, { type: "unsaved" });
    expect(unsaved).toEqual({ phase: "unsaved", itemId: null, id: INITIAL_CAPTURE.id });
    expect(canSend("Idee", unsaved.phase)).toBe(true);
    expect(reduceCapture(INITIAL_CAPTURE, { type: "unsaved" })).toBe(INITIAL_CAPTURE);
  });
});

describe("intake note", () => {
  test("takes the first non-empty line as title and cuts it at 60 characters", () => {
    expect(noteTitle("\n  Rechnung prüfen \nDetails")).toBe("Rechnung prüfen");
    const long = noteTitle("a".repeat(80));
    expect([...long]).toHaveLength(60);
    expect(long.endsWith("…")).toBe(true);
  });

  test("builds the request body with the given time and request id", () => {
    const now = new Date("2026-11-21T09:30:00.000Z");
    expect(intakeNote("  Idee\nmehr  ", now, "7d1d0c8e-2b6b-4b1a-9b8a-111111111111")).toEqual({
      client_request_id: "7d1d0c8e-2b6b-4b1a-9b8a-111111111111",
      independent_note: true,
      title: "Idee",
      body: "Idee\nmehr",
      captured_at: "2026-11-21T09:30:00.000Z",
    });
    expect(intakeNote("   ", now, "id")).toBeNull();
  });

  test("opens the note itself or the inbox", () => {
    expect(intakeHref("abc")).toBe("/intake/abc");
    expect(intakeHref(null)).toBe("/intake");
  });
});

describe("shortcut label", () => {
  const de = { ctrl: "Strg", space: "Leertaste" };
  const en = { ctrl: "Ctrl", space: "Space" };

  test("macOS shows symbols and the localized key name", () => {
    expect(shortcutLabel("Alt+Space", "darwin", de)).toBe("⌥ Leertaste");
    expect(shortcutLabel("Alt+Space", "darwin", en)).toBe("⌥ Space");
    expect(shortcutLabel("CommandOrControl+Shift+K", "darwin", en)).toBe("⌘ ⇧ K");
  });

  test("Windows and Linux spell the keys out", () => {
    expect(shortcutLabel("Control+Alt+Space", "win32", de)).toBe("Strg + Alt + Leertaste");
    expect(shortcutLabel("Control+Alt+Space", "linux", en)).toBe("Ctrl + Alt + Space");
  });

  test("the send modifier follows the platform", () => {
    expect(modifierLabel("darwin", de)).toBe("⌘");
    expect(modifierLabel("win32", de)).toBe("Strg");
  });
});

describe("bug #1621: a capture without a sign-in cannot be submitted", () => {
  test("a draft is submittable only while signed in", () => {
    expect(canSubmit("Idee", "editing", true)).toBe(true);
    expect(canSubmit("Idee", "editing", false)).toBe(false);
    expect(canSubmit("Idee", "failed", false)).toBe(false);
    expect(canSubmit("Idee", "signedOut", true)).toBe(false);
    expect(canSubmit("  ", "editing", true)).toBe(false);
  });
});
