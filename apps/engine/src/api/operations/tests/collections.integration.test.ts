import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { parseFileIdOrThrow } from "../../../api/files-schemas.ts";
import { executionSteps, executions, fileLinks, users } from "../../../db/schema/index.ts";
import { createHttpTestServer, type HttpTestServer } from "../../../http/tests/setup.ts";
import { createDeterministicHexFactory } from "../../../test-helpers/determinism/ids.ts";
import { emptyRoleId } from "../../../test-helpers/roles.ts";
import { seedTimestamp, seedUuid, seedWorkflow } from "../../../test-helpers/seed.ts";
import { taskBody } from "./task-golden-world.ts";

let ctx: HttpTestServer;
let deniedKey: string;

interface Page {
  items: Array<{ id: string; category?: string; title?: string }>;
  total: number;
  next_cursor: string | null;
  facets?: {
    state: Record<string, number>;
    category: Record<string, number>;
    source?: Record<string, number>;
  };
}

async function http(path: string, key = ctx.apiKey, init: RequestInit = {}) {
  const res = await fetch(`${ctx.baseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  return res;
}

async function page(path: string): Promise<Page> {
  const res = await http(path);
  expect(res.status).toBe(200);
  return (await res.json()) as Page;
}

async function walk(path: string): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 20; i += 1) {
    const sep = path.includes("?") ? "&" : "?";
    const current = await page(cursor ? `${path}${sep}cursor=${cursor}` : path);
    ids.push(...current.items.map((item) => item.id));
    cursor = current.next_cursor;
    if (!cursor) break;
  }
  return ids;
}

beforeAll(async () => {
  ctx = await createHttpTestServer("operations_collections");
  for (const [n, category] of [
    [1, "finance"],
    [2, "finance"],
    [3, "ops"],
    [4, "ops"],
    [5, "ops"],
  ] as const) {
    await seedWorkflow(ctx.db, {
      tenant_id: ctx.tenantId,
      id: seedUuid("workflow", 40 + n),
      created_at: seedTimestamp(n),
      updated_at: seedTimestamp(n),
      version: { id: seedUuid("workflow_version", 40 + n), created_at: seedTimestamp(n) },
      slug: `collection-${n}`,
      name: `Collection ${n}`,
      category,
    });
  }
  const [denied] = await ctx.db
    .insert(users)
    .values({
      tenant_id: ctx.tenantId,
      email: "denied-collections@test.local",
      role_id: await emptyRoleId(ctx.db, ctx.tenantId),
    })
    .returning();
  if (!denied) throw new Error("denied user insert returned no row");
  deniedKey = `wf_live_${createDeterministicHexFactory(0x60_1e)(16)}`;
  await ctx.testDb.pool.query(
    "INSERT INTO subkit.api_keys (tenant_id, user_id, prefix, token_sha256, scopes) VALUES ($1, $2, $3, $4, $5::jsonb)",
    [
      ctx.tenantId,
      denied.id,
      deniedKey.slice(0, 12),
      createHash("sha256").update(deniedKey).digest("hex"),
      JSON.stringify(["*"]),
    ],
  );
});

afterAll(async () => {
  await ctx.cleanup();
});

describe("GET /v1/workflows collection params", () => {
  test("the cursor walks every workflow exactly once in list order", async () => {
    const all = await page("/v1/workflows");
    expect(all.next_cursor).toBeNull();
    expect(all.facets).toBeUndefined();
    const walked = await walk("/v1/workflows?limit=2");
    expect(walked).toEqual(all.items.map((item) => item.id));
    const byName = await walk("/v1/workflows?limit=2&sort=name&order=asc&group_by=category");
    expect(new Set(byName).size).toBe(all.total);
  });

  test("offset paging keeps working and reports a cursor", async () => {
    const second = await page("/v1/workflows?limit=2&offset=2");
    expect(second.items).toHaveLength(2);
    expect(second.next_cursor).not.toBeNull();
  });

  test("facets count states and categories over the q-filtered set", async () => {
    const result = await page("/v1/workflows?facets=true&category=ops");
    expect(result.total).toBe(3);
    expect(result.facets?.category).toEqual({ finance: 2, ops: 3 });
    const state = result.facets?.state ?? {};
    expect(state.all).toBe(3);
    expect((state.needs ?? 0) + (state.on ?? 0) + (state.off ?? 0)).toBe(3);
    const searched = await page("/v1/workflows?facets=true&q=Collection%201");
    expect(searched.facets?.category).toEqual({ finance: 1 });
  });

  test("the state filter agrees with the state facet", async () => {
    const counted = await page("/v1/workflows?facets=true");
    for (const state of ["needs", "on", "off"] as const) {
      const filtered = await page(`/v1/workflows?state=${state}&facets=true`);
      expect(filtered.total).toBe(counted.facets?.state[state] ?? 0);
      expect(filtered.facets?.state).toEqual(counted.facets?.state ?? {});
    }
  });

  test("a foreign or broken cursor is a 400 with a hint", async () => {
    const first = await page("/v1/workflows?limit=1");
    const res = await http(`/v1/workflows?limit=1&sort=name&cursor=${first.next_cursor}`);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; hint?: string };
    expect(body.code).toBe("invalid_cursor");
    expect(body.hint).toBeString();
    expect((await http("/v1/workflows?cursor=%25%25")).status).toBe(400);
  });

  test("validation and permission still apply", async () => {
    expect((await http("/v1/workflows?state=sideways")).status).toBe(400);
    expect((await http("/v1/workflows?facets=yes")).status).toBe(400);
    expect((await http("/v1/workflows?facets=true", deniedKey)).status).toBe(403);
  });
});

describe("GET /v1/tasks collection params", () => {
  beforeAll(async () => {
    for (const [name, category] of [
      ["Invoice digest", "finance"],
      ["Payroll check", "finance"],
      ["Server report", "ops"],
    ] as const) {
      const res = await http("/v1/tasks", ctx.apiKey, {
        method: "POST",
        body: JSON.stringify(taskBody({ name, category })),
      });
      expect(res.status).toBe(201);
    }
  });

  test("q, cursor and facets", async () => {
    expect(await walk("/v1/tasks?limit=1&sort=name")).toHaveLength(3);
    const found = await page("/v1/tasks?q=payroll&facets=true");
    expect(found.total).toBe(1);
    expect(found.facets?.category).toEqual({ finance: 1 });
    const all = await page("/v1/tasks?facets=true&category=ops");
    expect(all.total).toBe(1);
    expect(all.facets?.category).toEqual({ finance: 2, ops: 1 });
    expect(all.facets?.state.all).toBe(1);
    const on = await page("/v1/tasks?state=on");
    const paused = await page("/v1/tasks?state=paused");
    const needs = await page("/v1/tasks?state=needs");
    expect(on.total + paused.total + needs.total).toBe(3);
  });

  test("a broken cursor and an unknown state are rejected", async () => {
    expect((await http("/v1/tasks?cursor=abc")).status).toBe(400);
    expect((await http("/v1/tasks?state=running")).status).toBe(400);
  });
});

describe("GET /v1/intake/items collection params", () => {
  beforeAll(async () => {
    const clips = [
      ["https://www.heise.de/news/a", "Heise A"],
      ["https://heise.de/news/b", "Heise B"],
      ["https://golem.de/c", "Golem C"],
      [null, "Plain note"],
    ] as const;
    for (const [index, [url, title]] of clips.entries()) {
      const res = await http("/v1/intake/items", ctx.apiKey, {
        method: "POST",
        body: JSON.stringify({
          client_request_id: seedUuid("workflow", 90 + index),
          title,
          ...(url ? { source_url: url } : {}),
          captured_at: "2026-12-01T10:00:00.000Z",
          body: `${title} body`,
        }),
      });
      expect(res.status).toBe(201);
    }
  });

  test("without limit or cursor every item comes back", async () => {
    const all = await page("/v1/intake/items");
    expect(all.items).toHaveLength(4);
    expect(all.total).toBe(4);
    expect(all.next_cursor).toBeNull();
  });

  test("source facet bundles clips by host", async () => {
    const result = await page("/v1/intake/items?facets=true");
    expect(result.facets?.source).toEqual({ "heise.de": 2, "golem.de": 1 });
    expect(result.facets?.state.all).toBe(4);
    const heise = await page("/v1/intake/items?source=heise.de&facets=true");
    expect(heise.total).toBe(2);
    expect(heise.facets?.source).toEqual({ "heise.de": 2, "golem.de": 1 });
  });

  test("q searches title, text and address; cursor pages", async () => {
    expect((await page("/v1/intake/items?q=golem")).total).toBe(1);
    expect((await page("/v1/intake/items?q=Plain%20note%20body")).total).toBe(1);
    expect(await walk("/v1/intake/items?limit=1")).toHaveLength(4);
    expect((await http("/v1/intake/items?cursor=zzz")).status).toBe(400);
  });
});

describe("GET /v1/executions/{id}/outputs/{file_id}/download", () => {
  let executionId: string;
  let otherExecutionId: string;
  let fileId: string;

  beforeAll(async () => {
    const created = await http("/v1/files/inline", ctx.apiKey, {
      method: "POST",
      body: JSON.stringify({
        filename: "report.pdf",
        content_type: "application/pdf",
        content_base64: Buffer.from("%PDF-1.4 test").toString("base64"),
      }),
    });
    expect(created.status).toBe(201);
    fileId = ((await created.json()) as { id: string }).id;
    const rows = await ctx.db
      .insert(executions)
      .values([
        {
          tenant_id: ctx.tenantId,
          status: "succeeded",
          request_source: "api",
          execution_mode: "dev",
        },
        {
          tenant_id: ctx.tenantId,
          status: "succeeded",
          request_source: "api",
          execution_mode: "dev",
        },
      ])
      .returning({ id: executions.id });
    executionId = rows[0]?.id ?? "";
    otherExecutionId = rows[1]?.id ?? "";
    await ctx.db.insert(fileLinks).values({
      tenant_id: ctx.tenantId,
      file_id: parseFileIdOrThrow(fileId),
      resource_type: "workflow_run",
      resource_id: executionId,
      role: "output",
    });
    await ctx.db.insert(executionSteps).values({
      tenant_id: ctx.tenantId,
      execution_id: executionId,
      step_key: "fetch",
      step_index: 0,
      kind: "request",
      status: "succeeded",
      output_preview: {
        file: { $file: fileId },
        filename: "report.pdf",
        content_type: "application/pdf",
        size_bytes: 13,
      },
    });
  });

  test("streams the output with its type and filename", async () => {
    const res = await http(`/v1/executions/${executionId}/outputs/${fileId}/download`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("report.pdf");
    expect(await res.text()).toBe("%PDF-1.4 test");
  });

  test("the steps list carries a file reference instead of inline data", async () => {
    const res = await http(`/v1/executions/${executionId}/steps`);
    const body = (await res.json()) as { items: Array<{ result: Record<string, unknown> | null }> };
    expect(body.items[0]?.result).toEqual({
      mime: "application/pdf",
      name: "report.pdf",
      file: {
        url: `/v1/executions/${executionId}/outputs/${fileId}/download`,
        name: "report.pdf",
        mime: "application/pdf",
        size: 13,
      },
    });
  });

  test("a file not linked to this run is not served", async () => {
    const res = await http(`/v1/executions/${otherExecutionId}/outputs/${fileId}/download`);
    expect(res.status).toBe(404);
  });

  test("callers without execution access are refused", async () => {
    const res = await http(`/v1/executions/${executionId}/outputs/${fileId}/download`, deniedKey);
    expect(res.status).toBe(403);
  });

  test("a malformed file id is a validation error", async () => {
    const res = await http(`/v1/executions/${executionId}/outputs/not-a-file/download`);
    expect(res.status).toBe(400);
  });
});
