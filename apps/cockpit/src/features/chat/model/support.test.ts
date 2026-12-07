import { describe, expect, test } from "bun:test";
import { createSupportStore } from "../hooks/support";
import {
  canSendSupport,
  newSupportDraft,
  reduceSupport,
  type SupportDraft,
  type SupportEvent,
  supportIsOpen,
  supportMessage,
  supportRailState,
} from "./support";

const run = (draft: SupportDraft, events: readonly SupportEvent[]) =>
  events.reduce(reduceSupport, draft);

const draft = newSupportDraft("report-1", {
  problem: "Saving fails",
  lastError: "timeout",
  context: [{ label: "workflow_id", value: "wf-1" }],
});

describe("support draft", () => {
  test("a prefilled draft is ready to send; an empty one opens for editing", () => {
    expect(draft.phase).toBe("draft");
    expect(draft.editing).toBe(false);
    expect(canSendSupport(draft)).toBe(true);
    const empty = newSupportDraft("report-2");
    expect(empty.editing).toBe(true);
    expect(canSendSupport(empty)).toBe(false);
    expect(reduceSupport(empty, { type: "send" })).toBe(empty);
  });

  test("draft → sending → sent → in progress → answered", () => {
    const answered = run(draft, [
      { type: "send" },
      { type: "delivered" },
      { type: "progressed", phase: "inProgress" },
      { type: "answered", reply: { text: "Neu anmelden.", at: "10:40" } },
    ]);
    expect(answered.phase).toBe("answered");
    expect(answered.reply?.text).toBe("Neu anmelden.");
  });

  test("offline queues the request; a later status still moves it on", () => {
    const queued = run(draft, [{ type: "send" }, { type: "queued" }]);
    expect(queued.phase).toBe("queued");
    expect(supportIsOpen(queued.phase)).toBe(true);
    expect(run(queued, [{ type: "progressed", phase: "sent" }]).phase).toBe("sent");
  });

  test("a failed send keeps the text and allows editing and another try", () => {
    const failed = run(draft, [{ type: "send" }, { type: "failed" }]);
    expect(failed.phase).toBe("failed");
    const edited = run(failed, [{ type: "typed", problem: "New" }, { type: "send" }]);
    expect(edited.phase).toBe("sending");
    expect(edited.problem).toBe("New");
  });

  test("a sent request ignores edits and never moves back", () => {
    const sent = run(draft, [
      { type: "send" },
      { type: "delivered" },
      { type: "progressed", phase: "inProgress" },
    ]);
    expect(reduceSupport(sent, { type: "typed", problem: "x" })).toBe(sent);
    expect(reduceSupport(sent, { type: "toggled", chip: "diagnostics" })).toBe(sent);
    expect(reduceSupport(sent, { type: "progressed", phase: "sent" })).toBe(sent);
  });

  test("chips toggle only while the draft is writable", () => {
    const toggled = run(draft, [
      { type: "toggled", chip: "diagnostics" },
      { type: "toggled", chip: "screenshot" },
    ]);
    expect([toggled.diagnostics, toggled.screenshot]).toEqual([false, true]);
  });

  test("the message carries the problem, the last error and the context", () => {
    expect(supportMessage(draft)).toBe("Saving fails\n\nError: timeout\n\n- workflow_id: wf-1");
  });

  test("the rail marks each step", () => {
    expect(supportRailState("sent", "sent")).toBe("active");
    expect(supportRailState("inProgress", "sent")).toBe("done");
    expect(supportRailState("inProgress", "answered")).toBe("pending");
    expect(supportRailState("answered", "answered")).toBe("done");
  });
});

describe("support store", () => {
  test("opening twice keeps the draft and fills an empty problem", () => {
    let n = 0;
    const store = createSupportStore(() => `id-${++n}`);
    store.open();
    store.open({ problem: "Broken" });
    expect(store.get()?.id).toBe("id-1");
    expect(store.get()?.problem).toBe("Broken");
    store.dispatch({ type: "send" });
    store.dispatch({ type: "delivered" });
    store.open({ problem: "New" });
    expect(store.get()?.id).toBe("id-2");
    store.close();
    expect(store.get()).toBeNull();
  });
});
