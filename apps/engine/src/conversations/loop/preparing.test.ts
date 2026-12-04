import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { EventSink } from "../event-sink.ts";
import type { TurnEvent } from "../types.ts";
import { emitPreparing, preparingEvent } from "./preparing.ts";

describe("preparing activity", () => {
  test("each stage carries the preparing phase, its stage and a label of its own", () => {
    const events = (["context", "skills", "model"] as const).map(preparingEvent);
    expect(events.map((ev) => (ev.type === "activity" ? [ev.phase, ev.stage] : null))).toEqual([
      ["preparing", "context"],
      ["preparing", "skills"],
      ["preparing", "model"],
    ]);
    const labels = events.map((ev) => (ev.type === "activity" ? ev.label : ""));
    expect(new Set(labels).size).toBe(3);
  });

  test("emitPreparing hands the event to the listener in call order", () => {
    const seen: TurnEvent[] = [];
    emitPreparing((ev) => seen.push(ev), "context");
    emitPreparing((ev) => seen.push(ev), "skills");
    expect(seen).toEqual([preparingEvent("context"), preparingEvent("skills")]);
  });

  test("a throwing listener never fails the turn, and no listener is fine", () => {
    expect(() =>
      emitPreparing(() => {
        throw new Error("stream closed");
      }, "context"),
    ).not.toThrow();
    expect(() => emitPreparing(undefined, "model")).not.toThrow();
  });

  test("the event sink lets all stages through back to back, before the first composing event", () => {
    const seen: TurnEvent[] = [];
    const events = new EventSink((ev) => seen.push(ev)).asArrayProxy();
    events.push(preparingEvent("skills"));
    events.push(preparingEvent("model"));
    events.push({ type: "activity", phase: "composing", label: "composing reply" });
    expect(seen.map((ev) => (ev.type === "activity" ? ev.phase : ev.type))).toEqual([
      "preparing",
      "preparing",
      "composing",
    ]);
  });

  test("the loop announces each stage before the work it names", () => {
    const source = readFileSync(resolve(import.meta.dir, "index.ts"), "utf8");
    const at = (needle: string) => {
      const index = source.indexOf(needle);
      expect(index).toBeGreaterThan(-1);
      return index;
    };
    expect(at('emitPreparing(p.onEvent, "context")')).toBeLessThan(at("await openTurn("));
    expect(at('preparingEvent("skills")')).toBeLessThan(at("await resolveTurnSkills("));
    expect(at('preparingEvent("model")')).toBeLessThan(at("await assembleTurnPrompt("));
    expect(at("await assembleTurnPrompt(")).toBeLessThan(at("await preflightTurn("));
  });
});
