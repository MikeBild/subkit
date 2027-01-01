import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { files } from "../../db/schema/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../../http/tests/setup.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";

let srv: HttpTestServer;
let storedId: string;

function list(query: string) {
  return fetch(`${srv.baseUrl}/v1/files?${query}`, {
    headers: { authorization: `Bearer ${srv.apiKey}`, connection: "close" },
  });
}

beforeAll(async () => {
  srv = await createHttpTestServer("files-list-cursor-http");
  const response = await fetch(`${srv.baseUrl}/v1/files/inline`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${srv.apiKey}`,
      "content-type": "application/json",
      connection: "close",
    },
    body: JSON.stringify({
      filename: "cursor-fixture.txt",
      content_type: "text/plain",
      content_base64: Buffer.from("cursor fixture").toString("base64"),
    }),
  });
  expect(response.status).toBe(201);
  storedId = ((await response.json()) as { id: string }).id;
}, 60_000);

afterAll(async () => {
  await srv?.cleanup();
});

describe("GET /v1/files with an unusable cursor (#1593)", () => {
  test.each([
    "2026-02-30T00:00:00Z|00000000-0000-4000-8000-000000000001",
    "2026-13-01T00:00:00Z|00000000-0000-4000-8000-000000000001",
    "2026-01-01T25:00:00Z|00000000-0000-4000-8000-000000000001",
  ])(
    "an impossible date in %s is ignored like any unusable cursor, never a 500",
    async (cursor) => {
      const response = await list(`cursor=${encodeURIComponent(cursor)}`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { items: Array<{ id: string }>; total: number };
      expect(body.items.map((item) => item.id)).toEqual([storedId]);
      expect(body.total).toBe(1);
    },
  );

  test("a garbage cursor is still ignored", async () => {
    const response = await list("cursor=not-a-cursor");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: Array<{ id: string }> };
    expect(body.items.map((item) => item.id)).toEqual([storedId]);
  });

  test("a well-formed cursor still continues behind its position", async () => {
    const response = await list(
      `cursor=${encodeURIComponent("2000-01-01T00:00:00.000000Z|00000000-0000-4000-8000-000000000001")}`,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: unknown[] };
    expect(body.items).toHaveLength(0);
  });
});

test("bug #1772: following next_cursor at limit 100 lists all 101 files when the boundary files share a created_at", async () => {
  const uuid = createDeterministicUuidFactory(0x1772);
  const category = "tie-1772";
  const shared = new Date("2026-12-19T12:00:00.000Z");
  const rows = Array.from({ length: 101 }, (_, index) => {
    const id = uuid();
    return {
      id,
      tenant_id: srv.tenantId,
      filename: `tie-${index}.txt`,
      category,
      status: "ready" as const,
      storage_uri: `memory://${id}`,
      size_bytes: 1,
      created_at: index < 97 ? new Date(shared.getTime() + (index + 1) * 1_000) : shared,
    };
  });
  await srv.db.insert(files).values(rows);

  const listed: string[] = [];
  const pageSizes: number[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: "100", category, ...(cursor ? { cursor } : {}) });
    const response = await list(query.toString());
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: Array<{ filename: string }>;
      total: number;
      next_cursor: string | null;
    };
    expect(body.total).toBe(101);
    pageSizes.push(body.items.length);
    listed.push(...body.items.map((item) => item.filename));
    cursor = body.next_cursor;
  } while (cursor && pageSizes.length < 5);

  expect(pageSizes).toEqual([100, 1]);
  expect(listed.toSorted()).toEqual(rows.map((row) => row.filename).toSorted());
});
