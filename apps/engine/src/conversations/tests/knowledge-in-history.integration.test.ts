import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as localProvider from "../../embeddings/local-provider.ts";
import { upsertKnowledgeBundle } from "../../knowledge/bundle-service.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { compactConversation } from "../service/compact.ts";
import {
  appendMessageWithTurn,
  type ConversationTestCtx,
  createConversationTestCtx,
  createConversationWithTurn,
} from "./setup.ts";

// PROJ-12: knowledge a chat already returned is not preloaded again.

const SOURCE = "Refund Handbook";
const HEADING = `## Knowledge: ${SOURCE}`;
const MARK = "finance desk";
const LINE = "1 matching knowledge passages are already in this conversation above.";
const QUESTION = "Who approves refund requests here?";
const CONTENT = `# Refunds\n\nRefund requests are approved by the ${MARK} within fourteen days.`;

let ctx: ConversationTestCtx;
let embeddings: ReturnType<typeof spyOn> | undefined;

async function writeHandbook(content: string): Promise<void> {
  await upsertKnowledgeBundle(
    {
      tenant_id: ctx.tenant_id,
      actor: { kind: "user", id: ctx.user_id },
      input: { name: SOURCE, slug: "refund-handbook" },
      files: [{ path: "refunds.md", content }],
    },
    ctx.testDb.db,
  );
}

async function newConversation(): Promise<string> {
  const conv = await createConversationWithTurn(
    { tenant_id: ctx.tenant_id, actor_id: ctx.user_id },
    ctx.testDb.db,
  );
  return conv.conversation.id;
}

/** Runs one chat turn and returns the system prompt and the full wire prompt of its first call. */
async function turn(conversation_id: string, message: string) {
  const mock = getMockProvider();
  const start = mock.calls.length;
  const promptStart = mock.prompts.length;
  await appendMessageWithTurn(
    {
      tenant_id: ctx.tenant_id,
      conversation_id,
      actor_id: ctx.user_id,
      message,
      principal: {
        provider: "test",
        kind: "user",
        id: ctx.user_id,
        tenant_id: ctx.tenant_id,
        roles: ["admin"],
      },
    },
    ctx.testDb.db,
  );
  const system = mock.calls.slice(start).find((call) => call.flow === "converse")?.system ?? "";
  const wire = JSON.stringify(mock.prompts[promptStart] ?? null);
  return { system, wire };
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

async function searchedConversation(): Promise<string> {
  const id = await newConversation();
  getMockProvider().setConversePlan(id, [
    { tool: "search_knowledge", args: { query: "refund approval" } },
    { text: "The handbook names who approves refunds." },
  ]);
  await turn(id, "Please look up how refund approval works.");
  return id;
}

beforeAll(async () => {
  embeddings = spyOn(localProvider, "embeddingsAvailable").mockResolvedValue(false);
  ctx = await createConversationTestCtx("knowledge_in_history");
  await writeHandbook(CONTENT);
}, 60_000);

afterAll(async () => {
  embeddings?.mockRestore();
  await ctx?.cleanup();
}, 30_000);

describe("knowledge already in the conversation is not preloaded again", () => {
  test("without an earlier search the question preloads the passage", async () => {
    const { system } = await turn(await newConversation(), QUESTION);
    expect(system).toContain(HEADING);
    expect(system).toContain(MARK);
    expect(system).not.toContain(LINE);
  });

  test("AC-1/AC-2: after search_knowledge returned the chunk, the next prompt holds it once", async () => {
    const id = await searchedConversation();
    const { system, wire } = await turn(id, QUESTION);
    expect(wire).toContain('"toolName":"search_knowledge"');
    expect(wire).toContain("fingerprint");
    expect(system).not.toContain(HEADING);
    expect(system).toContain(LINE);
    expect(occurrences(wire, MARK)).toBe(1);
  });

  test("AC-1: a read_knowledge result also counts as already in the conversation", async () => {
    const id = await newConversation();
    const sourceId = (
      await ctx.testDb.db.query.knowledgeSources.findFirst({
        where: (s, { eq }) => eq(s.slug, "refund-handbook"),
      })
    )?.id;
    expect(sourceId).toBeDefined();
    getMockProvider().setConversePlan(id, [
      { tool: "read_knowledge", args: { knowledge_source_id: sourceId } },
      { text: "I read the handbook." },
    ]);
    await turn(id, "Please read the whole refund handbook for me.");
    const { system, wire } = await turn(id, QUESTION);
    expect(wire).toContain('"toolName":"read_knowledge"');
    expect(system).not.toContain(HEADING);
    expect(system).toContain(LINE);
    expect(occurrences(wire, MARK)).toBe(1);
  });

  test("AC-3: after compaction removed the tool result, the chunk is preloaded again", async () => {
    const id = await searchedConversation();
    const compaction = await compactConversation(
      { tenant_id: ctx.tenant_id, conversation_id: id, actor_id: ctx.user_id, keep_last: 0 },
      ctx.testDb.db,
    );
    expect(compaction.messages_collapsed).toBeGreaterThan(0);
    const { system, wire } = await turn(id, QUESTION);
    expect(wire).not.toContain('"toolName":"search_knowledge"');
    expect(system).toContain(HEADING);
    expect(system).not.toContain(LINE);
  });

  test("AC-4: after the source changed, the chunk is preloaded again", async () => {
    const id = await searchedConversation();
    await writeHandbook(`${CONTENT}\n\nUrgent refunds go to the duty manager.`);
    const { system, wire } = await turn(id, QUESTION);
    expect(wire).toContain('"toolName":"search_knowledge"');
    expect(system).toContain(HEADING);
    expect(system).not.toContain(LINE);
    await writeHandbook(CONTENT);
  });
});
