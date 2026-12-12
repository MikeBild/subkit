import { expect, test } from "bun:test";
import catalog from "../journeys/catalog.json";
import type { Catalog } from "./core/catalog.ts";
import { selectedCases } from "./core/plan.ts";
import type { Subject } from "./core/subject.ts";

const id = "chat-cli-starts-review-of-selected-same-category-notes";
const suite = "launcher-selected-note-review";
test("AC-1/AC-2: main nightly and targeted selection include the review", () => {
  for (const only of [undefined, [id]]) {
    expect(selectedCases(catalog as Catalog, suite, { kind: "main" } as Subject, only)).toEqual([
      id,
    ]);
  }
});
const moduleUrl = new URL("../cli/selected-note-review/review.mjs", import.meta.url);
const good = () => ({
  exit: 0,
  base: "http://127.0.0.1:3210",
  receipt: { conversation_url: "http://127.0.0.1:3210/cockpit/chat/new" },
  before: ["old"],
  after: ["old", "new"],
  selected: ["a", "c"],
  excluded: "b",
  saved: ["c", "a"],
});
test("AC-1: independent saved scope can be reordered", async () => {
  const { reviewVerdict } = await import(moduleUrl.href);
  expect(reviewVerdict(good()).status).toBe("passed");
});
for (const [label, change] of Object.entries({
  "existing conversation": {
    receipt: { conversation_url: "http://127.0.0.1:3210/cockpit/chat/old" },
  },
  "two new conversations": { after: ["old", "new", "extra"] },
  "no new conversation": { after: ["old"] },
  "missing selected note": { saved: ["a"] },
  "extra note": { saved: ["a", "b", "c"] },
  "duplicate note": { saved: ["a", "c", "c"] },
  "missing readback": { saved: null },
  "CLI failure": { exit: 1 },
  "invalid receipt": { receipt: null },
  "foreign link": { receipt: { conversation_url: "https://example.test/cockpit/chat/new" } },
}))
  test(`AC-1: fails ${label}`, async () => {
    const { reviewVerdict } = await import(moduleUrl.href);
    const result = reviewVerdict({ ...good(), ...change });
    expect(result.status).toBe("failed");
    expect(result.expected).toBeTruthy();
    expect(result.actual).toBeTruthy();
  });

for (const saved of [
  ["c", "a"],
  ["a", "b", "c"],
]) {
  test(`AC-1: orchestrator uses HTTP readback, saved scope ${saved.join(",")}`, async () => {
    const { exerciseReview } = await import(moduleUrl.href);
    const calls: string[] = [];
    const notes = ["a", "b", "c"];
    const bodies = new Set();
    let lists = 0;
    const result = await exerciseReview({
      request: async (path: string, method = "GET", body?: Record<string, unknown>) => {
        calls.push(`${method} ${path}`);
        if (path === "/v1/intake/items") {
          expect(body?.category).toBe("dispatch");
          expect(bodies.has(body?.body)).toBe(false);
          bodies.add(body?.body);
          return { id: notes.shift() };
        }
        if (path === "/v1/conversations?owner=me") {
          return { items: (++lists === 1 ? ["old"] : ["old", "new"]).map((id) => ({ id })) };
        }
        expect(path).toBe("/v1/conversations/new");
        return { draft: { session: { intake_item_ids: saved } } };
      },
      cli: async (args: string[]) => {
        expect(args).toEqual(["intake", "review", "--items", "a,c", "--lang", "en", "--json"]);
        return { exit: 0, base: "http://127.0.0.1:3210", stdout: JSON.stringify(good().receipt) };
      },
    });
    expect(result.status).toBe(saved.length === 2 ? "passed" : "failed");
    expect(calls.at(-1)).toBe("GET /v1/conversations/new");
    expect(lists).toBe(2);
  });
}
