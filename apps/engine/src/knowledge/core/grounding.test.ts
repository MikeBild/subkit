import { describe, expect, test } from "bun:test";
import {
  knowledgeAlreadyAboveLine,
  knowledgePreloadPlan,
  knowledgeRef,
  partitionPreload,
  withinTokenBudget,
} from "./grounding.ts";

describe("knowledgePreloadPlan", () => {
  test("a chat question of three words pre-loads three hits within three percent", () => {
    expect(
      knowledgePreloadPlan({
        flow: "converse",
        latest_user_text: "  how do   refunds work? ",
        cap_tokens: 100_000,
      }),
    ).toEqual({ query: "how do refunds work?", limit: 3, token_budget: 3000 });
  });

  test("a short message is not worth a search", () => {
    expect(
      knowledgePreloadPlan({ flow: "converse", latest_user_text: "thanks !", cap_tokens: 100_000 }),
    ).toBeNull();
    expect(
      knowledgePreloadPlan({ flow: "converse", latest_user_text: "yes - ok", cap_tokens: 100_000 }),
    ).toBeNull();
    expect(
      knowledgePreloadPlan({ flow: "converse", latest_user_text: null, cap_tokens: 100_000 }),
    ).toBeNull();
  });

  test("other flows keep their own corpus loading", () => {
    expect(
      knowledgePreloadPlan({
        flow: "generate",
        latest_user_text: "build me a weekly report",
        cap_tokens: 100_000,
      }),
    ).toBeNull();
  });

  test("a cap too small for any budget pre-loads nothing", () => {
    expect(
      knowledgePreloadPlan({ flow: "converse", latest_user_text: "one two three", cap_tokens: 20 }),
    ).toBeNull();
  });

  test("a very long message is cut to the search length", () => {
    const plan = knowledgePreloadPlan({
      flow: "converse",
      latest_user_text: "word ".repeat(400),
      cap_tokens: 100_000,
    });
    expect(plan?.query.length).toBe(512);
  });
});

describe("withinTokenBudget", () => {
  test("keeps leading items until the budget is used up", () => {
    const items = [{ tokens: 40 }, { tokens: 50 }, { tokens: 20 }];
    expect(withinTokenBudget(items, 100)).toEqual([{ tokens: 40 }, { tokens: 50 }]);
    expect(withinTokenBudget(items, 30)).toEqual([]);
    expect(withinTokenBudget(items, 110)).toEqual(items);
  });
});

describe("knowledge already in the conversation", () => {
  const chunk = (id: string, fingerprint: string) => ({ id, fingerprint, tokens: 10 });

  test("AC-1: a chunk whose id and fingerprint are in the history is left out", () => {
    const present = new Set([knowledgeRef({ id: "c1", fingerprint: "f1" })]);
    expect(partitionPreload([chunk("c1", "f1"), chunk("c2", "f2")], present)).toEqual({
      kept: [chunk("c2", "f2")],
      omitted: [chunk("c1", "f1")],
    });
  });

  test("AC-4: a changed fingerprint or a new chunk id is preloaded again", () => {
    const present = new Set([knowledgeRef({ id: "c1", fingerprint: "f1" })]);
    expect(partitionPreload([chunk("c1", "f2"), chunk("c9", "f1")], present)).toEqual({
      kept: [chunk("c1", "f2"), chunk("c9", "f1")],
      omitted: [],
    });
  });

  test("AC-2: the line names how many passages are already above", () => {
    expect(knowledgeAlreadyAboveLine(2)).toBe(
      "2 matching knowledge passages are already in this conversation above.",
    );
  });
});
