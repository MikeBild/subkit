import { describe, expect, test } from "bun:test";
import type { SourceView } from "@/features/knowledge/model/knowledge";
import {
  sectionTotal,
  sourceGroupings,
  sourceSearchWords,
} from "@/features/knowledge/model/source-list-model";

function view(over: Partial<SourceView>): SourceView {
  return {
    id: "s",
    name: "Handbuch",
    kind: "url",
    status: "active",
    category: "ops",
    url: null,
    sections: 1,
    ingested: "2026-11-20T10:00:00Z",
    created: "2026-11-20T10:00:00Z",
    scheduled: false,
    error: null,
    describedBy: "human",
    ...over,
  };
}

const kindLabel = (kind: SourceView["kind"]) => `kind:${kind}`;

describe("the sources list", () => {
  const rows = [
    view({ id: "a", name: "Preise", kind: "text", category: "sales", sections: 4 }),
    view({ id: "b", name: "API", kind: "api", describedBy: "llm", sections: 2 }),
    view({ id: "c", name: "Handbuch", url: "https://docs.example.com", sections: 3 }),
  ];

  test("search covers the address and the localized kind", () => {
    expect(sourceSearchWords(rows[2] ?? view({}), kindLabel)).toEqual([
      "https://docs.example.com",
      "kind:url",
    ]);
    expect(sourceSearchWords(rows[0] ?? view({}), kindLabel)).toEqual(["kind:text"]);
  });

  test("groups by category, status or kind with the given labels", () => {
    const groupings = sourceGroupings({
      category: (c: string) => `cat:${c}`,
      status: (s: SourceView["status"]) => `status:${s}`,
      kind: kindLabel,
      groupCategory: "Category",
      groupStatus: "Status",
      groupKind: "Kind",
    });
    const row = view({ category: "ops", status: "off", kind: "file" });
    expect(groupings.map((g) => [g.id, g.label, g.key(row)])).toEqual([
      ["category", "Category", "cat:ops"],
      ["status", "Status", "status:off"],
      ["kind", "Kind", "kind:file"],
    ]);
  });

  test("counts the sections of the shown sources", () => {
    expect(sectionTotal(rows)).toBe(9);
    expect(sectionTotal([])).toBe(0);
  });
});
