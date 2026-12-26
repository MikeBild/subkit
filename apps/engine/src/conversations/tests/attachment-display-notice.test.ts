import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { attachInlineForTest } from "../../files/test-helpers.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { appendMessage, buildUserContentParts } from "../persistence/index.ts";
import { appendUserMessage, createConversation, getConversation } from "../service/index.ts";
import { type ConversationTestCtx, createConversationTestCtx } from "./setup.ts";

const nextId = createDeterministicUuidFactory(0xa77ac);

const NOTICE = "[An attachment could not be added to this message. Attach it again.]";

const PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
);

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("attachment_display_notice");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function newConversation(): Promise<string> {
  const created = await createConversation(
    { tenant_id: ctx.tenant_id, actor_id: ctx.user_id, initial_message: "look up a product" },
    ctx.testDb.db,
  );
  return created.conversation.id;
}

function lastUserText(detail: Awaited<ReturnType<typeof getConversation>>): string {
  const users = (detail?.messages ?? []).filter((m) => m.role === "user");
  const content = users[users.length - 1]?.content as { text?: unknown } | string | undefined;
  if (typeof content === "string") return content;
  return typeof content?.text === "string" ? content.text : "";
}

describe("bug #1667: an attached image shows a literal [file]", () => {
  test("the transcript keeps the sentinel of an image linked to the conversation", async () => {
    const conversation_id = await newConversation();
    const attached = await attachInlineForTest({
      db: ctx.testDb.db,
      tenant_id: ctx.tenant_id,
      conversation_id,
      filename: "screenshot.png",
      content: PNG,
      content_type: "image/png",
      slug: "screenshot",
    });
    await appendUserMessage(
      {
        tenant_id: ctx.tenant_id,
        conversation_id,
        actor_id: ctx.user_id,
        message: "what does this show?\n\n@attachment:screenshot",
      },
      ctx.testDb.db,
    );

    const text = lastUserText(await getConversation(ctx.tenant_id, conversation_id, ctx.testDb.db));

    expect(text).toContain(`[file:${attached.file_id}]`);
    expect(text).not.toContain("[file]");
  });

  test("the transcript names an attachment that cannot be used instead of [file]", async () => {
    const conversation_id = await newConversation();
    const foreign = `fid_${nextId()}`;
    await appendMessage(ctx.testDb.db, ctx.tenant_id, conversation_id, "user", {
      text: `what does this show? [file:${foreign}]`,
    });

    const text = lastUserText(await getConversation(ctx.tenant_id, conversation_id, ctx.testDb.db));

    expect(text).toBe(`what does this show? ${NOTICE}`);
    expect(text).not.toContain("[file]");
    expect(text).not.toContain(foreign);
  });

  test("the model sees a linked image as an image part", async () => {
    const conversation_id = await newConversation();
    const attached = await attachInlineForTest({
      db: ctx.testDb.db,
      tenant_id: ctx.tenant_id,
      conversation_id,
      filename: "screenshot-2.png",
      content: PNG,
      content_type: "image/png",
      slug: "screenshot-2",
    });

    const parts = await buildUserContentParts(
      ctx.testDb.db,
      ctx.tenant_id,
      conversation_id,
      `what does this show? [file:${attached.file_id}]`,
    );

    expect(Array.isArray(parts)).toBe(true);
    const kinds = (parts as Array<{ type: string }>).map((p) => p.type);
    expect(kinds).toContain("image");
    expect(JSON.stringify(parts)).not.toContain("[file]");
  });

  test("the model is told an attachment it cannot use was not attached", async () => {
    const conversation_id = await newConversation();
    const foreign = `fid_${nextId()}`;

    const parts = await buildUserContentParts(
      ctx.testDb.db,
      ctx.tenant_id,
      conversation_id,
      `what does this show? [file:${foreign}]`,
    );

    expect(parts).toBe(`what does this show? ${NOTICE}`);
  });

  test("an image linked to another conversation stays out of the prompt", async () => {
    const other = await newConversation();
    const conversation_id = await newConversation();
    const attached = await attachInlineForTest({
      db: ctx.testDb.db,
      tenant_id: ctx.tenant_id,
      conversation_id: other,
      filename: "elsewhere.png",
      content: new Uint8Array([...PNG, 1]),
      content_type: "image/png",
      slug: "elsewhere",
    });

    const parts = await buildUserContentParts(
      ctx.testDb.db,
      ctx.tenant_id,
      conversation_id,
      `and this? [file:${attached.file_id}]`,
    );

    expect(parts).toBe(`and this? ${NOTICE}`);
  });
});
