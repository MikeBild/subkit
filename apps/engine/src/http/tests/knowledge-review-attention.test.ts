import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AttentionV1 } from "../../operator/attention.ts";
import { browserSessionHeaders, createHttpTestServer, type HttpTestServer } from "./setup.ts";

let srv: HttpTestServer;
let session: Record<string, string>;
beforeAll(async () => {
  srv = await createHttpTestServer("review_attention");
  session = await browserSessionHeaders(srv, srv.userId);
}, 60_000);
afterAll(async () => {
  await srv?.cleanup();
});

async function call(path: string, method = "GET", body?: unknown, browser = true) {
  const response = await fetch(`${srv.baseUrl}/v1${path}`, {
    method,
    headers: {
      ...(browser ? session : { authorization: `Bearer ${srv.apiKey}` }),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(response.status).toBe(method === "POST" ? 201 : 200);
  return response.json();
}

const reviews = async (browser = true) =>
  ((await call("/attention", "GET", undefined, browser)) as AttentionV1).items.filter(
    (item) => item.kind === "knowledge_review",
  );

test("bug #1329: saved review dates immediately refresh warm session attention", async () => {
  const source = await call("/knowledge-sources/inline", "POST", {
    name: "Synthetic review source",
    slug: "review-attention",
    content: "# Review me",
  });
  const path = `/knowledge-sources/${source.id}`;
  const future = "2099-01-01T00:00:00.000Z";
  const overdue = "2020-01-01T00:00:00.000Z";
  expect(await reviews()).toEqual([]);
  await call(path, "PATCH", { review_due_at: future });
  expect(await reviews()).toEqual([]);
  await call(path, "PATCH", { review_due_at: overdue });
  expect((await call(path, "GET", undefined, false)).review_due_at).toBe(overdue);
  const due = await reviews();
  expect(due).toHaveLength(1);
  expect(due[0]).toMatchObject({
    subject: { id: source.id, name: source.name },
    actions: [
      {
        verb: "review",
        href: `/cockpit/knowledge/${source.id}`,
        primary: true,
        permission: "knowledge:read",
      },
    ],
  });
  expect(await reviews(false)).toEqual(due);
  await call(path, "PATCH", { review_due_at: future });
  expect(await reviews()).toEqual([]);
  await call(path, "PATCH", { review_due_at: overdue });
  expect(await reviews()).toHaveLength(1);
  await call(path, "PATCH", { review_due_at: null });
  expect(await reviews()).toEqual([]);
});
