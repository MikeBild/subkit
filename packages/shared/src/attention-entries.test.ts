import { describe, expect, test } from "bun:test";
import { attentionEntries, needsYouCount, needsYouEntries } from "./attention-entries.ts";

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

describe("needs-you entries", () => {
  const items = [
    { id: "conversation:1", kind: "conversation", subject: { kind: "conversation", id: "1" } },
    { id: "connector:2", kind: "connector", subject: { kind: "connector", id: "2" } },
    { id: "connector:2#reauth", kind: "connector", subject: { kind: "connector", id: "2" } },
    { id: "pair:3", kind: "pair_approval_waiting", subject: { kind: "workflow", id: "9" } },
    { id: "pair:4", kind: "pair_approval", subject: { kind: "workflow", id: "8" } },
    { id: "skills", kind: "skill_candidates", subject: null },
  ];

  test("drops repeated subjects and entries that only wait on someone else", () => {
    expect(needsYouEntries(items).map((item) => item.id)).toEqual([
      "conversation:1",
      "connector:2",
      "pair:4",
      "skills",
    ]);
  });

  test("counts exactly the entries it lists", () => {
    expect(needsYouCount(items)).toBe(4);
    expect(needsYouCount([])).toBe(0);
  });
});
