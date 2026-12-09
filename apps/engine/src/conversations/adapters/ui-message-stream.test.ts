import { describe, expect, test } from "bun:test";
import { readUIMessageStream } from "ai";
import {
  createUiMessageAdapter,
  type SubkitUIMessage,
  uiMessageStreamOf,
} from "./ui-message-stream.ts";

describe("TurnEvent to AI SDK UI message chunks", () => {
  test("text deltas open one text part and close it at the end", () => {
    const adapter = createUiMessageAdapter("m1");
    const chunks = [
      ...adapter.push({ type: "text_delta", text: "Hal" }),
      ...adapter.push({ type: "text_delta", text: "lo" }),
      ...adapter.finish(),
    ];
    expect(chunks).toEqual([
      { type: "start", messageId: "m1" },
      { type: "text-start", id: "m1-text-0" },
      { type: "text-delta", id: "m1-text-0", delta: "Hal" },
      { type: "text-delta", id: "m1-text-0", delta: "lo" },
      { type: "text-end", id: "m1-text-0" },
      { type: "finish" },
    ]);
  });

  test("a tool call closes the open text and maps to a dynamic tool part", () => {
    const adapter = createUiMessageAdapter("m2");
    const chunks = [
      ...adapter.push({ type: "text_delta", text: "Ich schaue nach." }),
      ...adapter.push({ type: "tool_call_start", call_id: "c1", tool: "find_workflow" }),
      ...adapter.push({ type: "tool_call_end", call_id: "c1", input: { q: "bericht" } }),
      ...adapter.push({
        type: "tool_result",
        call_id: "c1",
        tool: "find_workflow",
        output: { ok: true },
      }),
    ];
    expect(chunks.map((c) => c.type)).toEqual([
      "start",
      "text-start",
      "text-delta",
      "text-end",
      "tool-input-start",
      "tool-input-available",
      "tool-output-available",
    ]);
    expect(chunks[5]).toEqual({
      type: "tool-input-available",
      toolCallId: "c1",
      toolName: "find_workflow",
      input: { q: "bericht" },
      dynamic: true,
    });
  });

  test("cards, surfaces and activity become typed data parts", () => {
    const adapter = createUiMessageAdapter("m3");
    const card = { id: "k1", state: "open", kind: "confirm" };
    const chunks = [
      ...adapter.push({ type: "data_part", data_type: "card", payload: card }),
      ...adapter.push({
        type: "data_part",
        data_type: "surface",
        payload: { surfaceId: "k1", updateDataModel: { path: "/state", value: "superseded" } },
      }),
      ...adapter.push({ type: "activity", phase: "tool", label: "Suche", tool_name: "find" }),
      ...adapter.push({
        type: "elicit_request",
        elicitation_id: "k2",
        tool_name: "ask_user_text",
        summary: "Name?",
        input: { question: "Name?" },
      }),
    ];
    expect(chunks.slice(1)).toEqual([
      { type: "data-card", id: "k1", data: card },
      {
        type: "data-surface",
        id: "k1",
        data: { surfaceId: "k1", updateDataModel: { path: "/state", value: "superseded" } },
      },
      {
        type: "data-activity",
        id: "activity",
        data: { phase: "tool", label: "Suche", tool_name: "find" },
        transient: true,
      },
      {
        type: "data-card",
        id: "k2",
        data: {
          id: "k2",
          state: "open",
          tool_name: "ask_user_text",
          question: "Name?",
          summary: "Name?",
          input: { question: "Name?" },
        },
      },
    ]);
  });

  test("the stream reassembles into one assistant message whose card part updates in place", async () => {
    const stream = uiMessageStreamOf("m4", [
      { type: "text_delta", text: "Please confirm." },
      { type: "data_part", data_type: "card", payload: { id: "k1", state: "open" } },
      { type: "data_part", data_type: "card", payload: { id: "k1", state: "fulfilled" } },
      { type: "completed", status: "active" },
    ]);
    let last: SubkitUIMessage | undefined;
    for await (const message of readUIMessageStream<SubkitUIMessage>({ stream })) last = message;
    expect(last?.id).toBe("m4");
    const cards = last?.parts.filter((part) => part.type === "data-card") ?? [];
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: "k1", data: { state: "fulfilled" } });
    expect(last?.parts.find((part) => part.type === "text")).toMatchObject({
      text: "Please confirm.",
    });
  });
});
