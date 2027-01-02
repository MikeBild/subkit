import { describe, expect, test } from "bun:test";
import {
  type CollectionConfig,
  collectionReducer,
  deriveCollection,
  fromSearchParams,
  initialCollectionState,
  toSearchParams,
} from "@ui/lib/collection";

interface Row {
  id: string;
  title: string;
  cat: string;
  on: boolean;
}

const rows: Row[] = Array.from({ length: 10 }, (_, index) => ({
  id: `r${index}`,
  title: `Eintrag ${index}`,
  cat: index < 8 ? "Finanzen" : "Vertrieb",
  on: index % 2 === 0,
}));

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
  order: ["Vertrieb", "Finanzen"],
  limit: 6,
};

const start = initialCollectionState(config);

describe("collection core", () => {
  test("starts with the first filter, the first grouping and tiles", () => {
    expect(start).toEqual({
      q: "",
      filter: "all",
      group: "cat",
      view: "tiles",
      selected: [],
      collapsed: [],
      expanded: [],
    });
  });

  test("groups in the configured order and limits each group with a remainder", () => {
    const result = deriveCollection(rows, config, start);
    expect(result.groups.map((group) => [group.label, group.items.length, group.hidden])).toEqual([
      ["Vertrieb", 2, 0],
      ["Finanzen", 6, 2],
    ]);
  });

  test("expanding a group shows all of it, collapsing closes it", () => {
    const key = "cat:Finanzen";
    const expanded = collectionReducer(start, { type: "toggleMore", key });
    expect(deriveCollection(rows, config, expanded).groups[1]?.items.length).toBe(8);
    const collapsed = collectionReducer(start, { type: "toggleGroup", key });
    expect(deriveCollection(rows, config, collapsed).groups[1]?.open).toBe(false);
  });

  test("chips count the search matches per filter and mark the active one", () => {
    const state = collectionReducer(collectionReducer(start, { type: "search", q: "vertrieb" }), {
      type: "filter",
      id: "on",
    });
    const result = deriveCollection(rows, config, state);
    expect(result.chips.map((chip) => [chip.id, chip.count, chip.pressed])).toEqual([
      ["all", 2, false],
      ["on", 1, true],
      ["off", 1, false],
    ]);
    expect(result.shown.map((row) => row.id)).toEqual(["r8"]);
  });

  test("without grouping, one flat group holds everything", () => {
    const flat = collectionReducer(start, { type: "group", id: "none" });
    const result = deriveCollection(rows, config, flat);
    expect(result.groups.length).toBe(1);
    expect(result.groups[0]?.items.length).toBe(10);
  });

  test("selection toggles, adds many and clears", () => {
    let state = collectionReducer(start, { type: "toggleSelect", id: "r1" });
    state = collectionReducer(state, { type: "select", ids: ["r1", "r2"] });
    expect(deriveCollection(rows, config, state).selected.map((row) => row.id)).toEqual([
      "r1",
      "r2",
    ]);
    state = collectionReducer(state, { type: "toggleSelect", id: "r1" });
    expect(state.selected).toEqual(["r2"]);
    expect(collectionReducer(state, { type: "clearSelection" }).selected).toEqual([]);
  });

  test("the state round-trips through URL parameters and ignores unknown values", () => {
    const state = {
      ...start,
      q: "rechnung",
      filter: "off",
      group: "none",
      view: "rows" as const,
      selected: ["r1", "r3"],
    };
    const params = toSearchParams(state, start);
    expect(params.toString()).toBe("q=rechnung&filter=off&group=none&view=rows&selected=r1%2Cr3");
    expect(initialCollectionState(config, fromSearchParams(params, config))).toEqual(state);
    expect(toSearchParams(start, start).toString()).toBe("");
    expect(fromSearchParams(new URLSearchParams("view=grid&group=x"), config)).toEqual({});
  });

  test("an unknown filter shows everything and counts as no filter", () => {
    const state = initialCollectionState(
      config,
      fromSearchParams(new URLSearchParams("filter=bogus"), config),
    );
    const result = deriveCollection(rows, config, state);
    expect(result.shown).toHaveLength(rows.length);
    expect(result.filter).toBe(config.filters[0]?.id ?? "");
  });
});
