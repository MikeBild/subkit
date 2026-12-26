import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
} from "../../conversations/tests/setup.ts";
import { FakeGateway } from "../../test-helpers/chat/fake-gateway.ts";
import type { ChannelTarget } from "../gateway.ts";
import {
  type ChatReplyJob,
  ChatReplyJobSchema,
  deferChatReply,
  deliverDeferredReply,
  deliverReplyText,
} from "../reply-delivery.ts";
import { CHAT_RATES } from "../types.ts";

class RefusingGateway extends FakeGateway {
  override async send(): Promise<never> {
    throw new Error("the channel is unreachable");
  }
}

let ctx: ConversationTestCtx;
const queued: Array<{ job: ChatReplyJob; delay_ms: number }> = [];
const enqueueReply = async (job: ChatReplyJob, delay_ms: number) => {
  queued.push({ job, delay_ms });
};
const target = (channel_id: string): ChannelTarget => ({
  tenant_id: ctx.tenant_id,
  workspace_id: "T_REPLY",
  channel_id,
});

beforeAll(async () => {
  ctx = await createConversationTestCtx("reply_delivery");
});
afterAll(async () => {
  await ctx.cleanup();
});

describe("a finished chat reply", () => {
  test("is kept for later when the channel refuses it", async () => {
    queued.length = 0;
    await deliverReplyText(
      { adapter: new RefusingGateway(), enqueueReply },
      target("C_DOWN"),
      "Done.",
    );
    expect(queued).toHaveLength(1);
    expect(ChatReplyJobSchema.parse(queued[0]?.job).reply.content).toEqual({
      kind: "text",
      text: "Done.",
    });
  });

  test("still fails loudly without a queue to keep it", async () => {
    await expect(
      deliverReplyText({ adapter: new RefusingGateway() }, target("C_DOWN"), "Done."),
    ).rejects.toThrow("the channel is unreachable");
  });

  test("above the rate limit waits for the time the limit names", async () => {
    queued.length = 0;
    const adapter = new FakeGateway();
    const limit = CHAT_RATES.slack.per_minute;
    for (let i = 0; i <= limit; i++)
      await deliverReplyText({ adapter, enqueueReply }, target("C_BUSY"), `Reply ${i}`);
    expect(adapter.sends).toHaveLength(limit);
    expect(queued).toHaveLength(1);
    expect(queued[0]?.delay_ms).toBeGreaterThan(0);
    const job = queued[0]?.job;
    if (!job) throw new Error("missing job");
    const again = await deliverDeferredReply(
      { db: ctx.testDb.db, adapter, enqueueReply },
      "00000000-0000-4000-8000-000000000001",
      job,
    );
    expect(again).toBe("deferred");
    expect(queued).toHaveLength(2);
  });

  test("a card that no longer exists is not posted", async () => {
    queued.length = 0;
    await deferChatReply(
      { adapter: new FakeGateway(), enqueueReply },
      {
        tenant_id: ctx.tenant_id,
        platform: "slack",
        target: target("C_CARD"),
        content: {
          kind: "card",
          conversation_id: "00000000-0000-4000-8000-000000000002",
          card_id: "00000000-0000-4000-8000-000000000003",
        },
      },
      new Error("the channel is unreachable"),
    );
    const adapter = new FakeGateway();
    const job = queued[0]?.job;
    if (!job) throw new Error("missing job");
    const status = await deliverDeferredReply(
      { db: ctx.testDb.db, adapter, enqueueReply },
      "00000000-0000-4000-8000-000000000001",
      job,
    );
    expect(status).toBe("obsolete");
    expect(adapter.approvals).toHaveLength(0);
  });
});
