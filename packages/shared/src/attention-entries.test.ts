import { describe, expect, test } from "bun:test";
import { attentionEntries } from "./attention-entries.ts";

describe("attention entries", () => {
  test("keeps the first entry for each subject in source order", () => {
    const items = [
      { id: "workflow:42", subject: { kind: "workflow", id: "42" } },
      { id: "workflow:42#repair", subject: { kind: "workflow", id: "42" } },
      { id: "skills", subject: null },
      { id: "connector:3", subject: { kind: "connector", id: "3" } },
    ];
    expect(attentionEntries(items).map((item) => item.id)).toEqual([
      "workflow:42",
      "skills",
      "connector:3",
    ]);
  });
});
