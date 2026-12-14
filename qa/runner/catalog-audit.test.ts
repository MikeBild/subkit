import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const ids = [
  "auditor-exports-complete-ledger-beyond-list-ceiling",
  "catalog-category-clear-purpose-without-moving-members",
  "catalog-category-counts-reconcile-distinct-resource-kinds",
  "category-alias-accepts-eighty-unicode-characters",
];
for (const [i, id] of ids.entries())
  test(`AC-${i + 1}/AC-5: selects ${id}`, () => {
    expect(
      selectedCases(catalog as Catalog, `launcher-qa3-${i + 1}`, { kind: "main" } as Subject, [id]),
    ).toEqual([id]);
  });
const moduleUrl = new URL("../cli/catalog-audit/verdicts.mjs", import.meta.url);
test("AC-1: detects missing, duplicate and reordered event at page boundary", async () => {
  const { ledger } = await import(moduleUrl.href);
  const ids = Array.from({ length: 501 }, (_, i) => String(i));
  expect(ledger(ids, ids).status).toBe("passed");
  for (const bad of [
    ids.slice(0, 500),
    [...ids.slice(0, 500), "499"],
    [...ids.slice(0, 499), "500", "499"],
  ]) {
    const result = ledger(ids, bad);
    expect(result.status).toBe("failed");
    expect(result.actual.firstDivergence).toBeGreaterThanOrEqual(499);
  }
});
test("AC-2: cleared purpose cannot lose alias or member", async () => {
  const { purpose } = await import(moduleUrl.href);
  const good = {
    purpose: null,
    purpose_source: null,
    aliases: ["dispatch"],
    category: "qa",
    id: "item",
    total: 1,
    intake: 1,
  };
  expect(purpose(good, "qa", "item").status).toBe("passed");
  for (const change of [
    { purpose: "old" },
    { aliases: [] },
    { category: "other" },
    { id: "other" },
    { total: 0 },
  ])
    expect(purpose({ ...good, ...change }, "qa", "item").status).toBe("failed");
});
test("AC-3: both channels must count every kind exactly once", async () => {
  const { counts } = await import(moduleUrl.href);
  const good = {
    total: 3,
    workflow: 1,
    file: 1,
    intake: 1,
    connector: 0,
    knowledge_source: 0,
    skill: 0,
    task: 0,
  };
  expect(counts(good, good).status).toBe("passed");
  for (const channel of [0, 1])
    for (const change of [{ total: 4 }, { file: 2 }, { intake: 0 }]) {
      const inputs = [good, good];
      inputs[channel] = { ...good, ...change };
      expect(counts(...inputs).status).toBe("failed");
    }
});
test("AC-4: accept 80 code points, refuse 81 and retain saved value", async () => {
  const { alias } = await import(moduleUrl.href);
  const value = "🟦".repeat(80);
  const good = {
    control: 200,
    accepted: 200,
    rejected: 400,
    rejection: {
      code: "bad_request",
      message: "request validation failed",
      details: { fieldErrors: { aliases: ["Too big: expected string to have <=80 characters"] } },
    },
    saved: [value],
    after: [value],
  };
  expect(alias(good).status).toBe("passed");
  for (const change of [
    { control: 400 },
    { accepted: 400 },
    { rejected: 200 },
    { saved: [] },
    { after: [] },
  ])
    expect(alias({ ...good, ...change }).status).toBe("failed");
});

test("AC-1: the exercise reconciles page two and reports its divergent ID", async () => {
  const { exercise } = await import(
    new URL("../cli/catalog-audit/exercise.mjs", import.meta.url).href
  );
  for (const corrupt of [false, true]) {
    const events = Array.from({ length: 501 }, (_, i) => ({
      id: `event-${i}`,
      resource_name: "Inventory 東京 " + (i + 1),
      action: "task.updated",
      resource_type: "task",
      resource_id: "target",
    }));
    const reads: string[] = [];
    let creates = 0,
      updates = 0;
    const result = await exercise(ids[0], {
      request: async (path: string, method: string) => {
        if (method === "POST")
          return { status: 201, data: { id: ++creates === 1 ? "target" : "control", revision: 1 } };
        if (method === "PUT") {
          updates++;
          return { status: 200, data: { id: path.split("/").at(-1), revision: updates } };
        }
        reads.push(path);
        const params = new URL(path, "http://fixture").searchParams;
        if (params.get("resource_id") === "control")
          return {
            status: 200,
            data: {
              items: [
                {
                  id: "excluded",
                  action: "task.updated",
                  resource_type: "task",
                  resource_id: "control",
                },
              ],
              next_cursor: null,
            },
          };
        expect(params.get("resource_id")).toBe("target");
        expect(params.get("limit")).toBe("500");
        return {
          status: 200,
          data: {
            items: params.has("cursor") ? events.slice(500) : events.slice(0, 500),
            next_cursor: params.has("cursor") ? null : "page-two",
          },
        };
      },
      cli: async (args: string[]) => {
        expect(args).toContain("--resource-id=target");
        return { exit: 0 };
      },
      readExport: () =>
        [...events.slice(0, 500), corrupt ? { ...events[500], id: "wrong" } : events[500]]
          .map((x) => JSON.stringify(x))
          .join("\n") + "\n",
    });
    expect(updates).toBe(502);
    expect(reads).toHaveLength(3);
    expect(reads[1]).toContain("cursor=page-two");
    expect(result.status).toBe(corrupt ? "failed" : "passed");
    if (corrupt) expect(result.actual.firstDivergence).toBe(500);
  }
});
