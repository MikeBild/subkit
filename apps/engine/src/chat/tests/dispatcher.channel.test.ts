import { describe, expect, test } from "bun:test";
import { MAX_INLINE_BYTES } from "@shared/files-constants.ts";
import { and, eq } from "drizzle-orm";
import { storeUpload } from "../../api/operations/conversation-attachments.ts";
import { isRejection } from "../../api/operations/index.ts";
import {
  chatIdentities,
  chatWorkspaces,
  conversationMessages,
  executions,
  fileLinks,
  users,
} from "../../db/schema/index.ts";
import { callerFromPrincipal } from "../../execution/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { builtinRoleId } from "../../rbac/roles.ts";
import { channelFeatures } from "../adapters/chat-sdk/features.ts";
import { postResultFiles } from "../channel-files.ts";
import { handleChatEvent } from "../dispatcher.ts";
import type { Acknowledgement, ChannelTarget, OutboundFile, PostedMessage } from "../gateway.ts";
import { CHANNEL_NOTICES } from "../i18n/channel-notices.ts";
import { resolveChatPrincipal } from "../principal.ts";
import type { ChatEvent, ChatFile } from "../types.ts";
import { ctx, detBytes, FakeSlackAdapter, setupChatDispatcher } from "./dispatcher-fixtures.ts";

setupChatDispatcher();

class ChannelGatewayDouble extends FakeSlackAdapter {
  readonly features = channelFeatures("slack");
  readonly feedback: string[] = [];
  readonly files: Array<{ files: OutboundFile[]; text: string }> = [];
  constructor(private readonly bytes: Uint8Array = new TextEncoder().encode("a,b\n1,2\n")) {
    super("slack");
  }
  async typing(): Promise<void> {
    this.feedback.push("typing");
  }
  async acknowledge(_t: ChannelTarget, id: string, state: Acknowledgement): Promise<void> {
    this.feedback.push(`${id}:${state}`);
  }
  async download(_file: ChatFile): Promise<Uint8Array> {
    return this.bytes;
  }
  async postFiles(_t: ChannelTarget, files: OutboundFile[], text: string): Promise<PostedMessage> {
    this.files.push({ files, text });
    return { platform_message_id: "files-1" };
  }
}

let seq = 0;
async function linkedWorkspace(
  user_id: string = ctx.user_id,
): Promise<{ workspace_id: string; row_id: string }> {
  seq += 1;
  const workspace_id = `T_CH${seq}`;
  const [row] = await ctx.testDb.db
    .insert(chatWorkspaces)
    .values({
      tenant_id: ctx.tenant_id,
      platform: "slack",
      workspace_id,
      bot_ciphertext: detBytes(3),
      bot_iv: detBytes(3),
      bot_auth_tag: detBytes(3),
    })
    .returning({ id: chatWorkspaces.id });
  if (!row) throw new Error("workspace missing");
  await ctx.testDb.db.insert(chatIdentities).values({
    tenant_id: ctx.tenant_id,
    user_id,
    platform: "slack",
    workspace_id,
    platform_user_id: "U_CH",
  });
  return { workspace_id, row_id: row.id };
}

function event(workspace_id: string, extra: Partial<ChatEvent>): ChatEvent {
  return {
    platform: "slack",
    workspace_id,
    channel_id: "C_CH",
    thread_id: `17000000${seq}.000100`,
    user_id: "U_CH",
    kind: "mention",
    raw: {},
    ...extra,
  };
}

describe("channel commands", () => {
  test("/subkit status answers privately from the attention summary", async () => {
    const { workspace_id } = await linkedWorkspace();
    const gateway = new ChannelGatewayDouble();
    const out = await handleChatEvent(
      { db: ctx.testDb.db, adapter: gateway },
      event(workspace_id, { kind: "slash_command", text: "/subkit status" }),
    );
    expect(out).toEqual({ status: "ok" });
    const [notice] = gateway.sends;
    expect(notice?.kind).toBe("ephemeral");
    expect(notice?.user_id).toBe("U_CH");
    expect(notice?.text).toMatch(/needs your attention|Needs attention/);
    expect(gateway.feedback).toEqual([]);
  });

  test("support without a problem shows its usage, with one it opens the support card", async () => {
    const { workspace_id } = await linkedWorkspace();
    const gateway = new ChannelGatewayDouble();
    const deps = { db: ctx.testDb.db, adapter: gateway };
    const usage = await handleChatEvent(
      deps,
      event(workspace_id, { kind: "slash_command", text: "/subkit support" }),
    );
    expect(usage.status).toBe("help");
    expect(gateway.sends.at(-1)?.text).toBe(CHANNEL_NOTICES.en.supportUsage("subkit"));

    const first = await handleChatEvent(deps, event(workspace_id, { text: "hello" }));
    if (!first.conversation_id) throw new Error("conversation missing");
    getMockProvider().setConversePlan(first.conversation_id, [
      { tool: "report_problem", args: { problem: "The export times out." } },
    ]);
    const support = await handleChatEvent(
      deps,
      event(workspace_id, { kind: "slash_command", text: "/subkit support the export times out" }),
    );
    expect(support.approval_sent).toBe(true);
    expect(gateway.approvals.at(-1)?.card.question).toBe("The export times out.");
  });

  test("a card click on a closed or unknown card gets a private notice", async () => {
    const { workspace_id } = await linkedWorkspace();
    const gateway = new ChannelGatewayDouble();
    const out = await handleChatEvent(
      { db: ctx.testDb.db, adapter: gateway },
      event(workspace_id, {
        kind: "interaction",
        interaction: { action_id: "approve", value: "AAAAAAAAAAAA" },
      }),
    );
    expect(out.status).toBe("ignored");
    expect(gateway.sends.at(-1)).toMatchObject({
      kind: "ephemeral",
      user_id: "U_CH",
      text: CHANNEL_NOTICES.en.cardClosed,
    });
  });
});

describe("channel turn feedback and files", () => {
  test("types while the turn runs and swaps the receipt for done", async () => {
    const { workspace_id } = await linkedWorkspace();
    const gateway = new ChannelGatewayDouble();
    const out = await handleChatEvent(
      { db: ctx.testDb.db, adapter: gateway },
      event(workspace_id, { text: "what can you do?", message_id: "m-42" }),
    );
    expect(out.status).toBe("ok");
    expect(gateway.feedback[0]).toBe("typing");
    expect(gateway.feedback.at(-1)).toBe("m-42:done");
  });

  test("a message that ends early still settles its receipt", async () => {
    const { workspace_id } = await linkedWorkspace();
    const gateway = new ChannelGatewayDouble();
    const out = await handleChatEvent(
      { db: ctx.testDb.db, adapter: gateway },
      event(workspace_id, { text: "status", message_id: "m-7" }),
    );
    expect(out.status).toBe("ok");
    expect(gateway.feedback).toEqual(["m-7:done"]);
  });

  test("an attached file is stored, linked to the conversation and referenced in the turn", async () => {
    const [member] = await ctx.testDb.db
      .insert(users)
      .values({
        tenant_id: ctx.tenant_id,
        email: `member-${seq}@test.local`,
        role_id: await builtinRoleId(ctx.testDb.db, "member"),
      })
      .returning({ id: users.id });
    if (!member) throw new Error("member missing");
    const { workspace_id } = await linkedWorkspace(member.id);
    const gateway = new ChannelGatewayDouble();
    const out = await handleChatEvent(
      { db: ctx.testDb.db, adapter: gateway },
      event(workspace_id, {
        text: "",
        attachments: [
          { name: "numbers.csv", mime_type: "text/csv", size: 8 },
          { name: "movie.mov", size: MAX_INLINE_BYTES + 1 },
        ],
      }),
    );
    if (!out.conversation_id) throw new Error("conversation missing");
    const links = await ctx.testDb.db
      .select({ slug: fileLinks.slug })
      .from(fileLinks)
      .where(
        and(
          eq(fileLinks.resource_type, "conversation"),
          eq(fileLinks.resource_id, out.conversation_id),
        ),
      );
    expect(links.map((link) => link.slug)).toEqual(["numbers"]);
    const [first] = await ctx.testDb.db
      .select({ content: conversationMessages.content })
      .from(conversationMessages)
      .where(eq(conversationMessages.conversation_id, out.conversation_id))
      .limit(1);
    expect(JSON.stringify(first?.content)).toContain("[file:fid_");
    expect(gateway.sends.some((sent) => sent.text?.includes("“movie.mov” is larger than"))).toBe(
      true,
    );
  });

  test("a run's output file is posted to the channel, a sensitive run's is not", async () => {
    const gateway = new ChannelGatewayDouble();
    const principal = await resolveChatPrincipal(ctx.testDb.db, ctx.tenant_id, ctx.user_id);
    const link = {
      db: ctx.testDb.db,
      tenant_id: ctx.tenant_id,
      principal,
      request_source: "chat" as const,
    };
    const stored = await storeUpload(
      link,
      { filename: "result.csv", content_type: "text/csv", content_base64: "" },
      "test",
      new TextEncoder().encode("x,y\n"),
    );
    if (isRejection(stored)) throw new Error(stored.message);
    const run = async (input: unknown) => {
      const [row] = await ctx.testDb.db
        .insert(executions)
        .values({
          tenant_id: ctx.tenant_id,
          caller_context: callerFromPrincipal(principal, ctx.tenant_id),
          workflow_id: null,
          workflow_version_id: null,
          status: "succeeded",
          request_source: "chat",
          source_kind: "draft",
          execution_mode: "dev",
          input,
        })
        .returning({ id: executions.id });
      if (!row) throw new Error("execution missing");
      await ctx.testDb.db.insert(fileLinks).values({
        tenant_id: ctx.tenant_id,
        file_id: stored.row.id,
        resource_type: "workflow_run",
        resource_id: row.id,
        role: "output",
      });
      return {
        execution_id: row.id,
        ref: { file_id: `fid_${stored.row.id}`, name: "result.csv", mime: null, size: null },
      };
    };
    const plain = await run({});
    const sensitive = await run({ $sensitive: true, ciphertext: "c", iv: "i", auth_tag: "a" });
    const texts: string[] = [];
    await postResultFiles(
      { gateway, notices: CHANNEL_NOTICES.en, link },
      { tenant_id: ctx.tenant_id, workspace_id: "T", channel_id: "C" },
      [sensitive, plain],
      async (text) => {
        texts.push(text);
      },
      undefined,
    );
    expect(texts).toEqual([]);
    expect(gateway.files).toHaveLength(1);
    expect(gateway.files[0]?.text).toBe("Result file: result.csv");
    expect(new TextDecoder().decode(gateway.files[0]?.files[0]?.bytes)).toBe("x,y\n");
  });
});
