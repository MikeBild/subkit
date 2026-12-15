import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModelMessage } from "ai";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  conversationMessages,
  conversations,
  conversationToolCalls,
} from "../../db/schema/index.ts";
import { createLlmTestCtx, type LlmTestCtx } from "../../llm/tests/setup.ts";
import { buildModelMessages } from "../persistence/index.ts";
import { compactConversation } from "../service/compact.ts";

let ctx: LlmTestCtx;

beforeAll(async () => {
  ctx = await createLlmTestCtx("compaction-replay-order");
}, 60_000);

afterAll(async () => {
  await ctx.cleanup?.();
}, 30_000);

const BASE = Date.parse("2026-06-01T08:00:00.000Z");
const at = (second: number) => new Date(BASE + second * 1000);

async function conversation(): Promise<string> {
  const [row] = await ctx.testDb.db
    .insert(conversations)
    .values({ tenant_id: ctx.tenant_id, status: "active" })
    .returning({ id: conversations.id });
  return row!.id;
}

async function message(
  conversation_id: string,
  role: "user" | "assistant" | "system",
  content: Record<string, unknown>,
  created_at?: Date,
): Promise<string> {
  const [row] = await ctx.testDb.db
    .insert(conversationMessages)
    .values({ tenant_id: ctx.tenant_id, conversation_id, role, content, created_at })
    .returning({ id: conversationMessages.id });
  return row!.id;
}

async function call(
  conversation_id: string,
  parent_message_id: string,
  tool: string,
  output: Record<string, unknown>,
  created_at: Date,
) {
  await ctx.testDb.db.insert(conversationToolCalls).values({
    tenant_id: ctx.tenant_id,
    conversation_id,
    parent_message_id,
    tool,
    input: { q: tool },
    output,
    created_at,
  });
}

function texts(messages: ModelMessage[]): string[] {
  return messages.map((message) => {
    if (typeof message.content === "string") return `${message.role}:${message.content}`;
    const parts = message.content as Array<{ type: string; text?: string; toolName?: string }>;
    return `${message.role}:${parts
      .map((part) => part.text ?? `[${part.type}${part.toolName ? `:${part.toolName}` : ""}]`)
      .join("|")}`;
  });
}

describe("compaction keeps the newest messages it promises to keep", () => {
  test("keep_last messages are replayed after the summary", async () => {
    const id = await conversation();
    for (let i = 0; i < 10; i += 1)
      await message(id, i % 2 === 0 ? "user" : "assistant", { text: `m${i}` }, at(i));
    const result = await compactConversation(
      { tenant_id: ctx.tenant_id, conversation_id: id, actor_id: null, keep_last: 4 },
      ctx.testDb.db,
    );
    expect(result.messages_collapsed).toBe(6);
    await message(id, "user", { text: "m10" }, at(10));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay[0]).toStartWith("system:Compacted 6 earlier message(s).");
    expect(replay).toContain("assistant:m7");
    expect(replay).toContain("assistant:m9");
    expect(replay).not.toContain("assistant:m1");
    expect(replay).not.toContain("assistant:m5");
    expect(replay.indexOf("assistant:m7")).toBeGreaterThan(replay.indexOf("user:m6"));
    expect(replay.indexOf("assistant:m9")).toBeGreaterThan(replay.indexOf("user:m8"));
  });
});

describe("replay order does not depend on timestamps being distinct", () => {
  test("a tool call and the answer written at the same instant replay call first", async () => {
    const id = await conversation();
    await message(id, "user", { text: "find the invoice" }, at(0));
    const ask = await message(id, "assistant", { text: "searching" }, at(1));
    await call(id, ask, "search_files", { ok: true, hits: 1 }, at(2));
    await message(id, "assistant", { text: "found it" }, at(2));
    await message(id, "user", { text: "thanks, now archive it" }, at(3));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    const result = replay.findIndex((line) => line.startsWith("tool:"));
    expect(result).toBeGreaterThan(-1);
    expect(replay.indexOf("assistant:found it")).toBeGreaterThan(result);
  });

  test("a reply that shares the summary's timestamp is not mistaken for a later one", async () => {
    const id = await conversation();
    await message(id, "user", { text: "old question" }, at(0));
    await message(id, "assistant", { text: "old answer" }, at(1));
    await message(
      id,
      "system",
      { kind: "compacted", summary: "Compacted 2 earlier message(s). Earlier work." },
      at(1),
    );
    await message(id, "user", { text: "new question" }, at(2));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay[0]).toBe("system:Compacted 2 earlier message(s). Earlier work.");
    expect(replay).not.toContain("assistant:old answer");
    expect(replay).toContain("user:old question");
    expect(replay).toContain("user:new question");
  });
});

async function compact(conversation_id: string, keep_last: number) {
  return compactConversation(
    { tenant_id: ctx.tenant_id, conversation_id, actor_id: null, keep_last },
    ctx.testDb.db,
  );
}

async function latestSummary(conversation_id: string) {
  const [row] = await ctx.testDb.db
    .select({ id: conversationMessages.id, content: conversationMessages.content })
    .from(conversationMessages)
    .where(
      and(
        eq(conversationMessages.conversation_id, conversation_id),
        eq(conversationMessages.role, "system"),
      ),
    )
    .orderBy(
      desc(conversationMessages.created_at),
      sql`${conversationMessages.seq} DESC NULLS LAST`,
    )
    .limit(1);
  return row!;
}

describe("compaction boundary edge cases", () => {
  test("the summary names the first kept message, and keep_last 0 names none", async () => {
    const kept = await conversation();
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1)
      ids.push(await message(kept, i % 2 === 0 ? "user" : "assistant", { text: `k${i}` }, at(i)));
    await compact(kept, 2);
    expect((await latestSummary(kept)).content).toMatchObject({ replay_from_id: ids[4] });

    const none = await conversation();
    for (let i = 0; i < 4; i += 1)
      await message(none, i % 2 === 0 ? "user" : "assistant", { text: `n${i}` }, at(i));
    await compact(none, 0);
    expect((await latestSummary(none)).content).not.toHaveProperty("replay_from_id");
    await message(none, "user", { text: "n4" }, at(4));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, none));
    expect(replay).not.toContain("assistant:n1");
    expect(replay).not.toContain("assistant:n3");
    expect(replay.at(-1)).toBe("user:n4");
  });

  test("a second compaction summarizes the kept messages and keeps its own tail", async () => {
    const id = await conversation();
    for (let i = 0; i < 6; i += 1)
      await message(id, i % 2 === 0 ? "user" : "assistant", { text: `a${i}` }, at(i));
    await compact(id, 2);
    for (let i = 6; i < 10; i += 1)
      await message(id, i % 2 === 0 ? "user" : "assistant", { text: `a${i}` }, at(i + 10));
    const second = await compact(id, 2);
    expect(second.messages_collapsed).toBeGreaterThanOrEqual(5);
    await message(id, "user", { text: "a10" }, at(30));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay.filter((line) => line.startsWith("system:"))).toHaveLength(1);
    expect(replay).toContain("assistant:a9");
    for (const gone of ["assistant:a1", "assistant:a3", "assistant:a5", "assistant:a7"])
      expect(replay).not.toContain(gone);
  });

  test("a tool call inside the kept messages is replayed with its result", async () => {
    const id = await conversation();
    await message(id, "user", { text: "t0" }, at(0));
    await message(id, "assistant", { text: "t1" }, at(1));
    await message(id, "user", { text: "t2" }, at(2));
    const ask = await message(id, "assistant", { text: "t3" }, at(3));
    await call(id, ask, "lookup_order", { ok: true, order: 7 }, at(3));
    await compact(id, 2);
    await message(id, "user", { text: "t4" }, at(5));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    const callAt = replay.indexOf("assistant:[tool-call:lookup_order]");
    expect(callAt).toBeGreaterThan(0);
    expect(replay[callAt + 1]).toBe("tool:[tool-result:lookup_order]");
    expect(replay).not.toContain("assistant:t1");
  });

  test("a kept message that no longer exists falls back to the summary itself", async () => {
    const id = await conversation();
    for (let i = 0; i < 6; i += 1)
      await message(id, i % 2 === 0 ? "user" : "assistant", { text: `d${i}` }, at(i));
    await compact(id, 2);
    const summary = await latestSummary(id);
    const kept = (summary.content as { replay_from_id: string }).replay_from_id;
    await ctx.testDb.db.delete(conversationMessages).where(eq(conversationMessages.id, kept));
    await message(id, "user", { text: "d6" }, at(20));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay[0]).toStartWith("system:");
    expect(replay).not.toContain("assistant:d1");
    expect(replay).not.toContain("assistant:d5");
    expect(replay.at(-1)).toBe("user:d6");
  });

  test("a kept message from another conversation is ignored", async () => {
    const other = await conversation();
    const foreign = await message(other, "assistant", { text: "foreign" }, at(-100));
    const id = await conversation();
    await message(id, "user", { text: "f0" }, at(0));
    await message(id, "assistant", { text: "f1" }, at(1));
    await message(
      id,
      "system",
      { kind: "compacted", summary: "Compacted 2 earlier message(s).", replay_from_id: foreign },
      at(2),
    );
    await message(id, "user", { text: "f2" }, at(3));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay).not.toContain("assistant:f1");
    expect(replay).not.toContain("assistant:foreign");
    expect(replay.at(-1)).toBe("user:f2");
  });

  test("a summary written before the order column existed keeps the timestamp rule", async () => {
    const id = await conversation();
    await message(id, "user", { text: "l0" }, at(0));
    await message(id, "assistant", { text: "l1" }, at(1));
    const summary = await message(
      id,
      "system",
      { kind: "compacted", summary: "Compacted 2 earlier message(s)." },
      at(2),
    );
    const later = await message(id, "assistant", { text: "l2" }, at(2));
    await message(id, "user", { text: "l3" }, at(3));
    await ctx.testDb.db
      .update(conversationMessages)
      .set({ seq: null })
      .where(inArray(conversationMessages.id, [summary, later]));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay).not.toContain("assistant:l1");
    expect(replay).toContain("assistant:l2");
    expect(replay.at(-1)).toBe("user:l3");
  });
});

describe("compaction keeps every kept row exactly once", () => {
  test("tool calls interleaved in the kept tail replay once and in order", async () => {
    const id = await conversation();
    await message(id, "user", { text: "i0" }, at(0));
    await message(id, "assistant", { text: "i1" }, at(1));
    await message(id, "user", { text: "i2" }, at(2));
    const a = await message(id, "assistant", { text: "i3" }, at(3));
    await call(id, a, "first_lookup", { ok: true }, at(3));
    await message(id, "user", { text: "i4" }, at(4));
    const b = await message(id, "assistant", { text: "i5" }, at(5));
    await call(id, b, "second_lookup", { ok: true }, at(5));
    await message(id, "assistant", { text: "i6" }, at(5));
    await compact(id, 4);
    await message(id, "user", { text: "i7" }, at(9));
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay).not.toContain("assistant:i1");
    const order = [
      "assistant:i3",
      "assistant:[tool-call:first_lookup]",
      "user:i4",
      "assistant:i5",
      "assistant:[tool-call:second_lookup]",
      "assistant:i6",
      "user:i7",
    ].map((line) => replay.indexOf(line));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    const counted = replay.filter((line) => !line.startsWith("user:"));
    expect(new Set(counted).size).toBe(counted.length);
  });

  test("keep_last reaching past the previous summary never anchors on that summary", async () => {
    const id = await conversation();
    for (let i = 0; i < 6; i += 1)
      await message(id, i % 2 === 0 ? "user" : "assistant", { text: `r${i}` }, at(i));
    await compact(id, 2);
    const first = await latestSummary(id);
    await message(id, "user", { text: "r6" });
    await message(id, "assistant", { text: "r7" });
    await compact(id, 3);
    const second = await latestSummary(id);
    expect(second.id).not.toBe(first.id);
    const kept = (second.content as { replay_from_id?: string }).replay_from_id;
    expect(kept).toBeDefined();
    expect(kept).not.toBe(first.id);
    await message(id, "user", { text: "r8" });
    const replay = texts(await buildModelMessages(ctx.testDb.db, ctx.tenant_id, id));
    expect(replay.filter((line) => line.startsWith("system:"))).toHaveLength(1);
    expect(replay[0]).toStartWith("system:Compacted");
    expect(replay).not.toContain("assistant:r5");
    expect(replay).toContain("assistant:r7");
    expect(replay).not.toContain("assistant:r1");
    expect(replay).not.toContain("assistant:r3");
    const counted = replay.filter((line) => !line.startsWith("user:"));
    expect(new Set(counted).size).toBe(counted.length);
  });
});
