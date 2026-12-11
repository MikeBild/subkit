import { describe, expect, test } from "bun:test";
import { createMockAdapter, createMockState, createTestMessage } from "@chat-adapter/tests";
import { type Adapter, type ChatInstance, getEmoji, type WebhookOptions } from "chat";
import type { Db } from "../../../db/index.ts";
import type { ChatEvent, InboundChatPlatform } from "../../types.ts";
import { ChatSdkGateway, type PlatformCodec } from "./gateway.ts";

const DM_THREAD = "slack:D123:";
const TARGET = { tenant_id: "t1", workspace_id: "T1", channel_id: "D123" };

type Inbound = (chat: ChatInstance, adapter: Adapter, options?: WebhookOptions) => unknown;

function harness(platform: InboundChatPlatform = "slack", inbound?: Inbound) {
  const calls: string[] = [];
  let chat: ChatInstance | null = null;
  const adapter: Adapter = createMockAdapter("slack", {
    initialize: async (instance: ChatInstance) => {
      chat = instance;
    },
    handleWebhook: async (_request: Request, options?: WebhookOptions) => {
      if (chat && inbound) await inbound(chat, adapter, options);
      return new Response("ok");
    },
    addReaction: async (_thread: string, _message: string, emoji: unknown) => {
      calls.push(`add:${String(emoji)}`);
    },
    removeReaction: async (_thread: string, _message: string, emoji: unknown) => {
      calls.push(`remove:${String(emoji)}`);
    },
  });
  const codec: PlatformCodec = {
    platform,
    channel: platform === "telegram" ? "telegram" : "slack",
    reactions:
      platform === "telegram"
        ? { received: "eyes", done: "thumbs_up", failed: "thumbs_down" }
        : { received: "eyes", done: "check", failed: "x" },
    address: (threadId) =>
      threadId ? { workspace_id: "T1", channel_id: "D123", is_direct_message: true } : null,
    threadId: () => DM_THREAD,
    eventKey: (kind, id) => `${kind}:${id}`,
  };
  const gateway = new ChatSdkGateway({
    db: {} as Db,
    adapter,
    codec,
    state: createMockState(),
    binding: { tenant_id: "t1", workspace_row_id: "w1", locale: "en" },
    userName: "subkit",
  });
  const events: ChatEvent[] = [];
  const ingest = () =>
    gateway.ingest(new Request("https://engine.test/hook", { method: "POST" }), {
      enqueue: async (event) => {
        calls.push(`enqueue:${event.kind}`);
        events.push(event);
      },
    });
  return { adapter, gateway, calls, events, ingest };
}

describe("ChatSdkGateway inbound", () => {
  test("acknowledges a message before it is queued and carries its files", async () => {
    const message = createTestMessage("m1", "please check", {
      threadId: DM_THREAD,
      attachments: [
        {
          type: "file",
          name: "report.pdf",
          mimeType: "application/pdf",
          size: 2048,
          url: "https://files.example/report.pdf",
          fetchMetadata: { fileId: "F1" },
        },
      ],
    });
    const h = harness("slack", (chat, adapter, options) =>
      chat.processMessage(adapter, DM_THREAD, message, options),
    );
    await h.ingest();
    expect(h.calls).toEqual(["add:eyes", "enqueue:mention"]);
    expect(h.events[0]).toMatchObject({
      message_id: "m1",
      text: "please check",
      attachments: [
        {
          name: "report.pdf",
          mime_type: "application/pdf",
          size: 2048,
          fetch_metadata: { fileId: "F1" },
        },
      ],
    });
  });

  test("an incoming reaction on a card is never an approval and queues nothing", async () => {
    const h = harness("slack", (chat, adapter, options) =>
      chat.processReaction(
        {
          adapter,
          added: true,
          emoji: getEmoji("check"),
          rawEmoji: "white_check_mark",
          messageId: "card-1",
          threadId: DM_THREAD,
          user: {
            userId: "U1",
            userName: "u",
            fullName: "U",
            isBot: false,
            isMe: false,
          },
          raw: {},
        },
        options,
      ),
    );
    await h.ingest();
    expect(h.events).toEqual([]);
  });
});

describe("ChatSdkGateway outbound", () => {
  test("swaps the receipt reaction for done and failed per platform", async () => {
    const slack = harness("slack");
    await slack.gateway.acknowledge(TARGET, "m1", "done");
    expect(slack.calls).toEqual(["remove:eyes", "remove:x", "add:check"]);
    const telegram = harness("telegram");
    await telegram.gateway.acknowledge(TARGET, "m1", "failed");
    expect(telegram.calls).toEqual(["remove:eyes", "remove:thumbs_up", "add:thumbs_down"]);
  });

  test("a failing reaction never breaks the turn", async () => {
    const h = harness("slack");
    h.adapter.removeReaction = async () => {
      throw new Error("missing_scope");
    };
    await h.gateway.acknowledge(TARGET, "m1", "done");
    expect(h.calls).toEqual(["add:check"]);
  });

  test("a private notice falls back to a direct message where ephemerals are missing", async () => {
    const h = harness("slack");
    const sent = await h.gateway.send({ ...TARGET, kind: "ephemeral", user_id: "U1", text: "hi" });
    expect(h.adapter.openDM).toHaveBeenCalledWith("U1");
    expect(sent.thread_id).toBe("slack:DU1:");
  });

  test("typing goes through the adapter", async () => {
    const h = harness("slack");
    await h.gateway.typing(TARGET);
    expect(h.adapter.startTyping).toHaveBeenCalledWith(DM_THREAD);
  });

  test("downloads a queued file through the adapter's rehydrated fetch", async () => {
    const h = harness("slack");
    h.adapter.rehydrateAttachment = (attachment) => ({
      ...attachment,
      fetchData: async () =>
        Buffer.from(`bytes:${attachment.fetchMetadata?.fileId ?? "none"}`, "utf8"),
    });
    const bytes = await h.gateway.download({ name: "a.txt", fetch_metadata: { fileId: "F9" } });
    expect(new TextDecoder().decode(bytes)).toBe("bytes:F9");
  });

  test("a platform without rehydration refuses to download", async () => {
    const h = harness("slack");
    await expect(h.gateway.download({ name: "a.txt" })).rejects.toThrow("cannot download");
  });

  test("posts result files with the message", async () => {
    const h = harness("slack");
    await h.gateway.postFiles(
      TARGET,
      [{ filename: "out.csv", content_type: "text/csv", bytes: new Uint8Array([1, 2]) }],
      "Result file: out.csv",
    );
    expect(h.adapter.postMessage).toHaveBeenCalledWith(DM_THREAD, {
      markdown: "Result file: out.csv",
      files: [{ data: Buffer.from([1, 2]), filename: "out.csv", mimeType: "text/csv" }],
    });
  });
});
