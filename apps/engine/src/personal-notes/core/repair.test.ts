import { describe, expect, test } from "bun:test";
import { planRepair, type RepairableNote, STALE_AFTER_DAYS } from "./repair.ts";

const NOW = new Date("2026-12-03T09:00:00.000Z");
const DAY = 86_400_000;

function note(overrides: Partial<RepairableNote> & { id: string }): RepairableNote {
  return {
    area: "routines",
    text: "Sends invoices on Fridays.",
    origin: "stated",
    status: "mentioned_once",
    confirmed_at: null,
    source_count: 1,
    version: 1,
    updated_at: new Date(NOW.getTime() - DAY),
    expires_at: null,
    ...overrides,
  };
}

describe("planRepair", () => {
  test("archives a note whose expiry has passed and keeps one still running", () => {
    const actions = planRepair(
      [
        note({ id: "a", expires_at: new Date(NOW.getTime() - 1) }),
        note({ id: "b", text: "Other", expires_at: new Date(NOW.getTime() + DAY) }),
      ],
      NOW,
    );
    expect(actions).toEqual([{ id: "a", expected_version: 1, reason: "expired" }]);
  });

  test("archives an unconfirmed inferred note mentioned once after the stale window", () => {
    const old = new Date(NOW.getTime() - STALE_AFTER_DAYS * DAY);
    const actions = planRepair(
      [
        note({ id: "stale", origin: "inferred", updated_at: old }),
        note({ id: "stated", text: "Stated", updated_at: old }),
        note({
          id: "confirmed",
          text: "Confirmed",
          origin: "inferred",
          confirmed_at: old,
          updated_at: old,
        }),
        note({
          id: "learned",
          text: "Learned",
          origin: "inferred",
          status: "learned",
          updated_at: old,
        }),
        note({ id: "recent", text: "Recent", origin: "inferred" }),
      ],
      NOW,
    );
    expect(actions).toEqual([{ id: "stale", expected_version: 1, reason: "stale" }]);
  });

  test("merges notes with the same text in one area and keeps the stronger one", () => {
    const actions = planRepair(
      [
        note({ id: "weak", text: "Sends invoices on Fridays." }),
        note({ id: "strong", text: "sends invoices on fridays", confirmed_at: NOW, version: 3 }),
        note({ id: "elsewhere", area: "about", text: "Sends invoices on Fridays." }),
      ],
      NOW,
    );
    expect(actions).toEqual([
      { id: "weak", expected_version: 1, reason: "merged", replaced_by: "strong" },
    ]);
  });

  test("only plans the kinds it is asked for", () => {
    const actions = planRepair(
      [
        note({ id: "expired", expires_at: new Date(NOW.getTime() - 1) }),
        note({ id: "twin-a", text: "Twin" }),
        note({ id: "twin-b", text: "Twin" }),
      ],
      NOW,
      ["expired"],
    );
    expect(actions.map((action) => action.reason)).toEqual(["expired"]);
  });

  test("between unconfirmed twins it keeps more sources, then the newer one, then the lower id", () => {
    const merged = (a: RepairableNote, b: RepairableNote) =>
      planRepair([a, b], NOW, ["merged"]).map((action) => action.id);
    expect(merged(note({ id: "a" }), note({ id: "b", source_count: 2 }))).toEqual(["a"]);
    expect(merged(note({ id: "a", source_count: 2 }), note({ id: "b" }))).toEqual(["b"]);
    expect(merged(note({ id: "a" }), note({ id: "b", updated_at: NOW }))).toEqual(["a"]);
    expect(merged(note({ id: "a", updated_at: NOW }), note({ id: "b" }))).toEqual(["b"]);
    expect(merged(note({ id: "b" }), note({ id: "a" }))).toEqual(["b"]);
  });
});
