import { describe, expect, test } from "bun:test";
import {
  answerAsk,
  askedEvent,
  CONFIRMATION_REQUESTED,
  type ConfirmationSend,
  confirmationsPath,
  type PendingAsk,
  pendingAsks,
  requestedDevice,
} from "./live-confirmations.ts";

const confirmation = {
  device_id: "dev-1",
  capability: "browser" as const,
  target: "„Bestellen“ auf shop.example",
  deadline_at: "2026-11-21T10:15:00.000Z",
  command_id: "c".repeat(64),
  binding_hash: "b".repeat(64),
};
const ask: PendingAsk = { confirmation_id: "tc-1", conversation_id: "conv-1", confirmation };

describe("a step on this device waits for the person", () => {
  test("the engine stream names the device that asks", () => {
    expect(requestedDevice(CONFIRMATION_REQUESTED, JSON.stringify({ device_id: "dev-1" }))).toBe(
      "dev-1",
    );
    expect(requestedDevice("device.command", JSON.stringify({ device_id: "dev-1" }))).toBeNull();
    expect(requestedDevice("", JSON.stringify({ device_id: "dev-1" }))).toBeNull();
    expect(requestedDevice(CONFIRMATION_REQUESTED, JSON.stringify({ device_id: 7 }))).toBeNull();
    expect(requestedDevice(CONFIRMATION_REQUESTED, "null")).toBeNull();
    expect(requestedDevice(CONFIRMATION_REQUESTED, "{")).toBeNull();
  });

  test("the device's waiting steps are read, anything malformed is dropped as a whole", () => {
    expect(pendingAsks({ items: [ask] })).toEqual([ask]);
    expect(pendingAsks({ items: [{ ...ask, confirmation: { device_id: "x" } }] })).toEqual([]);
    expect(pendingAsks(null)).toEqual([]);
    expect(confirmationsPath("dev 1")).toBe("/v1/devices/dev%201/confirmations");
  });

  test("each waiting step becomes an ask in the live view", () => {
    expect(askedEvent(ask, 1000)).toEqual({
      type: "asked",
      command_id: "c".repeat(64),
      confirmation_id: "tc-1",
      confirmation,
      at: 1000,
    });
    expect(
      askedEvent({ ...ask, confirmation: { ...confirmation, command_id: null } }, 5),
    ).toMatchObject({ command_id: "tc-1" });
  });

  test("the answer acts on the open card of the step's tool call", async () => {
    const sent: { method: string; path: string; body?: unknown }[] = [];
    const send: ConfirmationSend = async (method, path, body) => {
      sent.push({ method, path, ...(body === undefined ? {} : { body: JSON.parse(body) }) });
      if (method === "GET")
        return {
          status: 200,
          json: {
            cards: [
              { id: "card-done", tool_call_id: "tc/1", state: "fulfilled" },
              { id: "card-else", tool_call_id: "tc-2", state: "open" },
              { id: "card/open", tool_call_id: "tc/1", state: "open" },
            ],
          },
        };
      return { status: 200, json: {} };
    };
    const answered = await answerAsk(
      send,
      { conversation_id: "conv 1", confirmation_id: "tc/1" },
      "confirm",
    );
    expect(answered).toEqual({ status: 200 });
    expect(sent).toEqual([
      { method: "GET", path: "/v1/conversations/conv%201/cards" },
      {
        method: "POST",
        path: "/v1/conversations/conv%201/cards/card%2Fopen/act",
        body: { action: "answer", output: { confirmed: true } },
      },
    ]);
  });

  test("a declined step answers confirmed false and a step without a card sends nothing", async () => {
    const posts: unknown[] = [];
    const send =
      (cards: unknown): ConfirmationSend =>
      async (method, _path, body) => {
        if (method === "GET") return { status: 200, json: { cards } };
        posts.push(JSON.parse(body ?? "null"));
        return { status: 200, json: {} };
      };
    await answerAsk(
      send([{ id: "card-1", tool_call_id: "tc-1", state: "open" }]),
      { conversation_id: "conv-1", confirmation_id: "tc-1" },
      "decline",
    );
    expect(posts).toEqual([{ action: "answer", output: { confirmed: false } }]);
    expect(
      await answerAsk(send([]), { conversation_id: "conv-1", confirmation_id: "tc-1" }, "confirm"),
    ).toEqual({ status: 404 });
    expect(posts).toHaveLength(1);
  });
});
