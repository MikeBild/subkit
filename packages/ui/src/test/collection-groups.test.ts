import { describe, expect, test } from "bun:test";
import {
  type CollectionConfig,
  collectionReducer,
  deriveCollection,
  initialCollectionState,
  stepActive,
  visibleIds,
} from "@ui/lib/collection";
import fc from "fast-check";

interface Row {
  id: string;
  title: string;
  cat: string;
  on: boolean;
  pinned: boolean;
  fresh: boolean;
}

const config: CollectionConfig<Row> = {
  id: (row) => row.id,
  text: (row) => `${row.title} ${row.cat}`,
  filters: [
    { id: "all", label: "Alle", test: () => true },
    { id: "on", label: "Ein", test: (row) => row.on },
    { id: "off", label: "Aus", test: (row) => !row.on },
  ],
  groupings: [
    { id: "cat", label: "Kategorie", key: (row) => row.cat },
    { id: "none", label: "Keine", key: null },
  ],
  top: [
    { id: "new", label: "Neu angelegt", test: (row) => row.fresh },
    { id: "pinned", label: "Angeheftet", test: (row) => row.pinned },
  ],
  limit: 6,
};

const row = (index: number, patch: Partial<Row> = {}): Row => ({
  id: `r${index}`,
  title: `Eintrag ${index}`,
  cat: index % 2 === 0 ? "Finanzen" : "Vertrieb",
  on: index % 3 !== 0,
  pinned: false,
  fresh: false,
  ...patch,
});

const start = initialCollectionState(config);

describe("collection top groups", () => {
  test("new and pinned items lead the groups and leave their category", () => {
    const rows = [row(0, { fresh: true }), row(1, { pinned: true }), row(2), row(3)];
    const result = deriveCollection(rows, config, start);
    expect(result.groups.map((group) => [group.label, group.items.map((item) => item.id)])).toEqual(
      [
        ["Neu angelegt", ["r0"]],
        ["Angeheftet", ["r1"]],
        ["Finanzen", ["r2"]],
        ["Vertrieb", ["r3"]],
      ],
    );
  });

  test("without grouping there are no top groups", () => {
    const rows = [row(0, { fresh: true }), row(1)];
    const flat = collectionReducer(start, { type: "group", id: "none" });
    expect(deriveCollection(rows, config, flat).groups.map((group) => group.items.length)).toEqual([
      2,
    ]);
  });

  test("server counts replace the local chip counts and the total", () => {
    const result = deriveCollection([row(1)], config, start, {
      total: 4000,
      filters: { all: 4000, on: 3000, off: 1000 },
    });
    expect(result.total).toBe(4000);
    expect(result.chips.map((chip) => chip.count)).toEqual([4000, 3000, 1000]);
  });

  test("a reset restores the defaults", () => {
    const changed = collectionReducer(collectionReducer(start, { type: "search", q: "x" }), {
      type: "filter",
      id: "off",
    });
    expect(collectionReducer(changed, { type: "reset", state: start })).toEqual(start);
  });
});

describe("keyboard cursor", () => {
  test("J and K step through the visible items and stop at the ends", () => {
    const ids = ["a", "b", "c"];
    expect(stepActive(ids, null, 1)).toBe("a");
    expect(stepActive(ids, null, -1)).toBe("c");
    expect(stepActive(ids, "b", 1)).toBe("c");
    expect(stepActive(ids, "c", 1)).toBe("c");
    expect(stepActive(ids, "a", -1)).toBe("a");
    expect(stepActive([], "a", 1)).toBeNull();
  });

  test("collapsed groups hide their items from the cursor", () => {
    const rows = [row(0), row(1), row(2)];
    const collapsed = collectionReducer(start, { type: "toggleGroup", key: "cat:Finanzen" });
    const result = deriveCollection(rows, config, collapsed);
    expect(visibleIds(result, config.id)).toEqual(["r1"]);
  });
});

const rowArb = fc.record({
  id: fc.uuid(),
  title: fc.string({ maxLength: 12 }),
  cat: fc.constantFrom("Finanzen", "Vertrieb", "Support"),
  on: fc.boolean(),
  pinned: fc.boolean(),
  fresh: fc.boolean(),
});

const stateArb = fc.record({
  q: fc.constantFrom("", "a", "Eintrag", "zz"),
  filter: fc.constantFrom("all", "on", "off"),
  group: fc.constantFrom("cat", "none"),
});

describe("collection properties", () => {
  test("every shown item lands in exactly one group, before the limit", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(rowArb, { selector: (entry) => entry.id, maxLength: 40 }),
        stateArb,
        (rows, patch) => {
          const state = { ...start, ...patch };
          const result = deriveCollection(rows, config, state);
          const members = result.groups.reduce((sum, group) => sum + group.total, 0);
          expect(members).toBe(result.shown.length);
          for (const group of result.groups) {
            expect(group.items.length + group.hidden).toBe(group.total);
          }
        },
      ),
      { seed: 20261106, numRuns: 200 },
    );
  });

  test("chip counts never exceed the search matches and the active filter matches shown", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(rowArb, { selector: (entry) => entry.id, maxLength: 40 }),
        stateArb,
        (rows, patch) => {
          const state = { ...start, ...patch };
          const result = deriveCollection(rows, config, state);
          const all = result.chips.find((chip) => chip.id === "all")?.count ?? 0;
          for (const chip of result.chips) expect(chip.count).toBeLessThanOrEqual(all);
          const active = result.chips.find((chip) => chip.pressed);
          expect(active?.count).toBe(result.shown.length);
        },
      ),
      { seed: 20261106, numRuns: 200 },
    );
  });
});
