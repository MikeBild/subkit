import { describe, expect, test } from "bun:test";
import { noteResultOf } from "./note-result";

const kept = {
  ok: true,
  data: {
    outcome: "kept",
    notes: [
      { id: "n1", area: "routines", slug: "vacation", abstract: "Vacation", kind: "created" },
    ],
  },
};

describe("noteResultOf", () => {
  test("reads what the server kept, and only for remember_for_me with a result", () => {
    expect(noteResultOf("remember_for_me", "output-available", kept)).toEqual({
      outcome: "kept",
      notes: [{ id: "n1", area: "routines", abstract: "Vacation", kind: "created" }],
    });
    expect(noteResultOf("find_my_notes", "output-available", kept)).toBeNull();
    expect(noteResultOf("remember_for_me", "input-available", kept)).toBeNull();
  });

  test("keeps only known reasons and falls back to nothing_found", () => {
    const answer = (reasons: unknown[]) =>
      noteResultOf("remember_for_me", "output-available", {
        ok: true,
        data: { outcome: "nothing_kept", reasons },
      });
    expect(answer(["secret", "made_up"])).toEqual({ outcome: "nothing_kept", reasons: ["secret"] });
    expect(answer(["made_up"])).toEqual({ outcome: "nothing_kept", reasons: ["nothing_found"] });
  });

  test("a failed writer or a switched-off setting is a failure card, other errors are not", () => {
    const error = (error_code: string) =>
      noteResultOf("remember_for_me", "output-available", { ok: false, error_code });
    expect(error("notes_writer_failed")).toEqual({
      outcome: "failed",
      code: "notes_writer_failed",
    });
    expect(error("notes_switched_off")).toEqual({ outcome: "failed", code: "notes_switched_off" });
    expect(error("person_required")).toBeNull();
  });
});
