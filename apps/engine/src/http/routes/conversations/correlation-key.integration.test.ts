import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversations } from "../../../db/schema/index.ts";
import { seedWorkflow } from "../../../test-helpers/seed.ts";
import { createHttpTestServer, type HttpTestServer } from "../../tests/setup.ts";

let ctx: HttpTestServer;

beforeAll(async () => {
  ctx = await createHttpTestServer("conversation-correlation-key");
}, 60_000);

afterAll(async () => {
  if (ctx) await ctx.cleanup();
});

function create(body: Record<string, unknown>, accept = "application/json") {
  return fetch(`${ctx.baseUrl}/v1/conversations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${ctx.apiKey}`,
      "content-type": "application/json",
      accept,
    },
    body: JSON.stringify(body),
  });
}

async function json(response: Response) {
  return (await response.json()) as Record<string, unknown> & {
    conversation?: { id: string; correlation_key?: string | null };
    details?: Record<string, unknown>;
  };
}

async function rowsWithKey(key: string) {
  return ctx.db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.correlation_key, key));
}

async function workflow(slug: string) {
  const { workflow } = await seedWorkflow(ctx.db, {
    tenant_id: ctx.tenantId,
    slug,
    name: slug,
    dag: { name: slug, slug, steps: [] },
  });
  return workflow.id;
}

describe("POST /v1/conversations with a correlation_key", () => {
  test("the first create stores the key, a second one names the holder and creates nothing", async () => {
    const first = await create({ correlation_key: "http-1" });
    expect(first.status).toBe(201);
    const created = await json(first);
    expect(created.conversation?.correlation_key).toBe("http-1");

    const again = await create({ correlation_key: "  http-1 " });
    expect(again.status).toBe(409);
    const refused = await json(again);
    expect(refused.code).toBe("conversation_exists");
    expect(refused.details).toMatchObject({
      conversation_id: created.conversation?.id,
      correlation_key: "http-1",
      status: "active",
    });
    expect(String(refused.hint)).toContain(
      `/v1/conversations/${created.conversation?.id}/messages`,
    );
    expect(await rowsWithKey("http-1")).toHaveLength(1);
  });

  test("a key held for another workflow is a conflict", async () => {
    const a = await workflow("http-key-a");
    const b = await workflow("http-key-b");
    expect((await create({ correlation_key: "http-subject", workflow_id: a })).status).toBe(201);
    const wrong = await create({ correlation_key: "http-subject", workflow_id: b });
    expect(wrong.status).toBe(409);
    const body = await json(wrong);
    expect(body.code).toBe("correlation_key_conflict");
    expect(body.details).toMatchObject({ target_workflow_id: a });
    const same = await create({ correlation_key: "http-subject", workflow_id: a });
    expect((await json(same)).code).toBe("conversation_exists");
  });

  test("abandoning the holder frees the key", async () => {
    const first = await json(await create({ correlation_key: "http-free" }));
    await ctx.db
      .update(conversations)
      .set({ status: "abandoned" })
      .where(eq(conversations.id, first.conversation!.id));
    const next = await create({ correlation_key: "http-free" });
    expect(next.status).toBe(201);
    expect((await json(next)).conversation?.id).not.toBe(first.conversation?.id);
  });

  test("a streamed create is refused before the stream opens", async () => {
    expect((await create({ correlation_key: "http-sse" })).status).toBe(201);
    const streamed = await create(
      { correlation_key: "http-sse", initial_message: "Continue." },
      "text/event-stream",
    );
    expect(streamed.status).toBe(409);
    expect((await json(streamed)).code).toBe("conversation_exists");
    expect(await rowsWithKey("http-sse")).toHaveLength(1);
  });

  test("simultaneous creates with one key leave one conversation", async () => {
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => create({ correlation_key: "http-race" })),
    );
    const statuses = responses.map((response) => response.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(4);
    for (const response of responses)
      if (response.status === 409) expect((await json(response)).code).toBe("conversation_exists");
    expect(await rowsWithKey("http-race")).toHaveLength(1);
  });

  test("invalid keys are rejected and create nothing", async () => {
    for (const key of ["", "   ", "k".repeat(201), "a\u0007b"]) {
      const response = await create({ correlation_key: key });
      expect(response.status).toBe(400);
    }
  });

  test("without a key every create is a new conversation", async () => {
    const a = await json(await create({ title: "One" }));
    const b = await json(await create({ title: "Two" }));
    expect(a.conversation?.id).not.toBe(b.conversation?.id);
    expect(a.conversation?.correlation_key).toBeNull();
  });
});
