import { afterAll, beforeAll, expect, test } from "bun:test";
import { and, desc, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/types.ts";
import { auditLog } from "../../db/schema/index.ts";
import { getTestNow } from "../../test-helpers/determinism/clock.ts";
import { readWorkflowState, writeWorkflowState } from "../../workflow-state/index.ts";
import { notifyOnceLedgerKey, notifyOnceStoredKey } from "../core/notify-once.ts";
import { runExecution } from "../engine.ts";
import {
  createEngineCtx,
  createMockServer,
  createWorkflowRow,
  type EngineTestCtx,
  jsonResponse,
  type MockServer,
} from "./setup.ts";

let ctx: EngineTestCtx;
let mock: MockServer;
let feed: unknown[] = [];
let sendStatus = 200;
const sent: unknown[] = [];

beforeAll(async () => {
  ctx = await createEngineCtx("notify-once");
  mock = await createMockServer(async (req, res) => {
    if (req.url?.startsWith("/items")) return jsonResponse(res, 200, feed);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "null") as unknown;
    if (sendStatus === 200) sent.push(body);
    return jsonResponse(res, sendStatus, sendStatus === 200 ? { id: "msg" } : { error: "down" });
  });
});

afterAll(async () => {
  await mock.close();
  await ctx.cleanup();
});

async function watcher(slug: string, ttl_days?: number) {
  return createWorkflowRow(ctx, {
    name: slug,
    slug,
    steps: [
      {
        id: "fetch",
        kind: "request",
        method: "GET",
        url: `${mock.baseUrl}/items`,
        side_effects: "read",
        max_retries: 0,
      },
      {
        id: "fresh",
        kind: "notify_once",
        items_from: "fetch.data",
        key: "url",
        commit_after: "send",
        ...(ttl_days !== undefined ? { ttl_days } : {}),
      },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: `${mock.baseUrl}/send`,
        max_retries: 0,
        body: { items: "${scope.fresh.data.items}" },
      },
      {
        id: "report",
        kind: "transform",
        expression:
          "return { already_sent: input.scope.fresh.data.already_sent, new_count: input.scope.fresh.data.new_count };",
      },
    ],
  });
}

async function run(workflow_id: string, items: unknown[], hold = false) {
  feed = items;
  sent.length = 0;
  return runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input: {},
    ...(hold ? { options: { hold_writes: true } } : {}),
  });
}

const a = { title: "A", url: "https://dealer.example/a?utm_source=x" };
const b = { title: "B", url: "https://dealer.example/b" };

test("a second run only sends items that were not sent before", async () => {
  const { workflow_id } = await watcher("notify-once-repeat");
  const first = await run(workflow_id, [a, b]);
  expect(first.status).toBe("succeeded");
  expect(sent).toEqual([{ items: [a, b] }]);

  const c = { title: "C", url: "https://dealer.example/c" };
  const second = await run(workflow_id, [{ ...a, url: "https://DEALER.example/a/" }, b, c]);
  expect(second.status).toBe("succeeded");
  expect(sent).toEqual([{ items: [c] }]);
  expect(second.output).toEqual({ already_sent: 2, new_count: 1 });
});

test("a failed send records no keys, so the next run sends the items again", async () => {
  const { workflow_id } = await watcher("notify-once-failed-send");
  sendStatus = 500;
  const failed = await run(workflow_id, [a]);
  sendStatus = 200;
  expect(failed.status).toBe("failed");
  expect(
    await readWorkflowState(ctx.testDb.db, ctx.tenantId, workflow_id, notifyOnceLedgerKey("fresh")),
  ).toBeUndefined();
  const retried = await run(workflow_id, [a]);
  expect(retried.status).toBe("succeeded");
  expect(sent).toEqual([{ items: [a] }]);
});

test("a held preview reads the ledger but records nothing", async () => {
  const { workflow_id } = await watcher("notify-once-preview");
  const preview = await run(workflow_id, [a], true);
  expect(preview.status).toBe("succeeded");
  expect(sent).toEqual([]);
  expect(
    await readWorkflowState(ctx.testDb.db, ctx.tenantId, workflow_id, notifyOnceLedgerKey("fresh")),
  ).toBeUndefined();
});

test("keys older than the TTL are sent again", async () => {
  const { workflow_id } = await watcher("notify-once-ttl", 30);
  const old = new Date(getTestNow() - 31 * 24 * 60 * 60_000).toISOString();
  const recent = new Date(getTestNow() - 29 * 24 * 60 * 60_000).toISOString();
  await writeWorkflowState(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    workflow_id,
    key: notifyOnceLedgerKey("fresh"),
    value: {
      version: 1,
      sent: {
        [notifyOnceStoredKey("https://dealer.example/a")]: old,
        [notifyOnceStoredKey("https://dealer.example/b")]: recent,
      },
    },
  });
  await run(workflow_id, [a, b]);
  expect(sent).toEqual([{ items: [a] }]);
});

test("the ledger survives restarts as workflow state and the commit is audited", async () => {
  const { workflow_id } = await watcher("notify-once-durable");
  const execution = await run(workflow_id, [b]);
  const state = await readWorkflowState(
    ctx.testDb.db,
    ctx.tenantId,
    workflow_id,
    notifyOnceLedgerKey("fresh"),
  );
  const ledger = state?.value as { sent: Record<string, string> };
  expect(Object.keys(ledger.sent)).toEqual([notifyOnceStoredKey("https://dealer.example/b")]);
  expect(JSON.stringify(ledger)).not.toContain("dealer.example");
  const [audit] = await ctx.testDb.db
    .select({ result: auditLog.result, metadata: auditLog.metadata })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, ctx.tenantId),
        eq(auditLog.action, AuditAction.STATE_WRITE),
        eq(auditLog.resource_id, workflow_id),
      ),
    )
    .orderBy(desc(auditLog.ts))
    .limit(1);
  expect(audit?.result).toBe("success");
  expect(audit?.metadata).toMatchObject({
    execution_id: execution.execution_id,
    step_id: "send",
    notify_once_step: "fresh",
    recorded: 1,
  });
});
