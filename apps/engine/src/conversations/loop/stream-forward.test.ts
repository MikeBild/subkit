import { describe, expect, test } from "bun:test";
import type { TurnEvent } from "../types.ts";
import { forwardTextStream } from "./stream.ts";

type Forwarded = Parameters<typeof forwardTextStream>[2]["fullStream"];
type Part = Forwarded extends AsyncIterable<infer P> ? P : never;

const delta = (text: string) => ({ type: "text-delta", id: "t", text }) as Part;
const part = (type: "tool-call" | "finish-step") => ({ type }) as Part;

async function forward(steps: readonly (Part | (() => void))[], events: TurnEvent[] = []) {
  async function* parts() {
    for (const step of steps) {
      if (typeof step === "function") step();
      else yield step;
    }
  }
  await forwardTextStream({ events, engineUrl: undefined, p: {} }, [], {
    fullStream: parts() as unknown as Forwarded,
  });
  return events;
}

const texts = (events: readonly TurnEvent[]) =>
  events.flatMap((event) => (event.type === "text_delta" ? [event.text] : []));

describe("forwardTextStream", () => {
  test("a short sentence is sent before the next step starts", async () => {
    const events: TurnEvent[] = [];
    let seen: string[] = [];
    await forward(
      [
        delta("I open the page."),
        part("finish-step"),
        () => {
          seen = texts(events);
        },
        delta("1. First"),
      ],
      events,
    );
    expect(seen).toEqual(["I open the page."]);
    expect(texts(events)).toEqual(["I open the page.", "\n\n1. First"]);
  });

  test("text before a tool call is sent with the call, not after it", async () => {
    const events: TurnEvent[] = [];
    let seen: string[] = [];
    await forward(
      [
        delta("I open the page."),
        part("tool-call"),
        () => {
          seen = texts(events);
        },
      ],
      events,
    );
    expect(seen).toEqual(["I open the page."]);
  });

  test("steps without text add no gap and an existing gap is not doubled", async () => {
    const silent = await forward([part("finish-step"), delta(""), delta("Done.")]);
    expect(texts(silent)).toEqual(["Done."]);
    const spaced = await forward([delta("One.\n\n"), part("finish-step"), delta("Two.")]);
    expect(texts(spaced).join("")).toBe("One.\n\nTwo.");
  });

  test("a secret split across chunks is still hidden", async () => {
    const token = `ghp_${"a1B2".repeat(9)}`;
    const events = await forward([
      delta(`Token ${token.slice(0, 12)}`),
      delta(`${token.slice(12)} end`),
      part("finish-step"),
    ]);
    expect(texts(events).join("")).not.toContain(token);
  });
});
