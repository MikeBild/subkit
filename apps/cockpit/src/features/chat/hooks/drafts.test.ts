import { describe, expect, test } from "bun:test";
import {
  bindDraft,
  type ChatDrafts,
  discardDraft,
  draftOf,
  editDraft,
  hasDraft,
  openDraft,
  restoreDraft,
  sendFromDraft,
  startDrafts,
  trayIdsHeldBack,
} from "./drafts";

const A = { kind: "existing", id: "a" } as const;
const B = { kind: "existing", id: "b" } as const;
const NEW = { kind: "new" } as const;
const type = (state: ChatDrafts, text: string) => editDraft(state, state.view, () => ({ text }));
const shown = (state: ChatDrafts) => draftOf(state, state.view).text;

describe("chat drafts", () => {
  test("a switch turns the queued message into the start of its own draft", () => {
    const queued = editDraft(startDrafts(A, "Then that"), "a", () => ({
      queued: { message: "First this", references: [], trayIds: ["t1"] },
      trayIds: ["t2"],
    }));
    expect([...trayIdsHeldBack(queued)]).toEqual(["t1"]);
    const other = openDraft(queued, B);
    expect(shown(other)).toBe("");
    expect([...trayIdsHeldBack(other)].sort()).toEqual(["t1", "t2"]);
    const back = openDraft(other, A);
    expect(draftOf(back, "a")).toMatchObject({
      text: "First this\n\nThen that",
      trayIds: ["t1", "t2"],
      queued: null,
    });
    expect(trayIdsHeldBack(back).size).toBe(0);
  });

  test("an id that arrives after its chat was already opened joins both drafts", () => {
    const sending = type(sendFromDraft(startDrafts(NEW, ""), "new:0", []), "Typed before");
    const opened = type(openDraft(sending, A), "Typed after");
    const bound = bindDraft(opened, "a", "new:0");
    expect(shown(bound)).toBe("Typed before\n\nTyped after");
    expect(bindDraft(bound, "a", "new:0")).toEqual(bound);
  });

  test("an unresolved start page never hands the unsent new chat to a conversation", () => {
    const unsent = startDrafts(NEW, "Unsent");
    const automatic = openDraft(openDraft(unsent, B), { kind: "automatic" });
    const resolved = bindDraft(automatic, "a", automatic.view);
    expect(shown(resolved)).toBe("");
    expect(shown(openDraft(resolved, NEW))).toBe("Unsent");
  });

  test("an unsaved chat that fails never puts its text or files into another new chat", () => {
    const file = { key: "f", kind: "file", id: "f1", name: "invoice.txt" } as const;
    const origin = { key: "new:0", id: null };
    const failed = { text: "First", attachments: [file] };
    const sending = openDraft(sendFromDraft(startDrafts(NEW, ""), "new:0", []), NEW);
    const kept = restoreDraft(type(sending, "Second"), origin, failed);
    expect(draftOf(kept, kept.view)).toMatchObject({ text: "Second", attachments: [] });
    const next = openDraft(kept, NEW);
    expect(draftOf(next, next.view)).toMatchObject(failed);
    expect(shown(openDraft(next, NEW))).toBe("Second");

    const blank = restoreDraft(sending, origin, failed);
    expect(draftOf(blank, blank.view)).toMatchObject(failed);
  });

  test("two conversations never share one draft", () => {
    const first = bindDraft(sendFromDraft(startDrafts(NEW, ""), "new:0", []), "a", "new:0");
    const second = type(bindDraft(first, "b", "new:0"), "Only for the second");
    expect(shown(openDraft(second, A))).toBe("");
    expect(shown(openDraft(second, B))).toBe("Only for the second");
  });

  test("a send releases only the handed over files it takes along", () => {
    const state = editDraft(startDrafts(A, ""), "a", () => ({ trayIds: ["t1", "t2"] }));
    expect(draftOf(sendFromDraft(state, "a", ["t1"]), "a").trayIds).toEqual(["t2"]);
  });

  test("a deleted conversation leaves no draft and holds no files", () => {
    const state = openDraft(
      editDraft(startDrafts(A, "Text"), "a", () => ({ trayIds: ["t1"] })),
      B,
    );
    const left = discardDraft(state, "a");
    expect(hasDraft(left)).toBe(false);
    expect(trayIdsHeldBack(left).size).toBe(0);
  });
});
