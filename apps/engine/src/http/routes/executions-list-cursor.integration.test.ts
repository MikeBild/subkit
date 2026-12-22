import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHttpTestServer, type HttpTestServer } from "../../http/tests/setup.ts";

let srv: HttpTestServer;

function list(query: string) {
  return fetch(`${srv.baseUrl}/v1/executions?${query}`, {
    headers: { authorization: `Bearer ${srv.apiKey}`, connection: "close" },
  });
}

beforeAll(async () => {
  srv = await createHttpTestServer("executions-list-cursor-http");
}, 60_000);

afterAll(async () => {
  await srv?.cleanup();
});

describe("GET /v1/executions keeps accepting the cursors it accepted before (#1593)", () => {
  test.each([
    "2026-01-01T24:00:00Z|00000000-0000-4000-8000-000000000001",
    "2026-01-01T23:59:60Z|00000000-0000-4000-8000-000000000001",
    "2026-12-19T12:00:00.123456Z|00000000-0000-4000-8000-000000000001",
  ])("the cursor %s answers 200 with an empty page, never a 500", async (cursor) => {
    const response = await list(`cursor=${encodeURIComponent(cursor)}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: unknown[]; next_cursor: string | null };
    expect(body.items).toHaveLength(0);
    expect(body.next_cursor).toBeNull();
  });
});
