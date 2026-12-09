import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { chatCards, conversations } from "../../db/schema/index.ts";
import { createExecution, finalizeExecution, markExecutionRunning } from "../../execution/state.ts";
import { createEngineCtx, type EngineTestCtx } from "../../execution/tests/setup.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { openRunResultCard, runResultPayload, runResultPhase } from "./run-result.ts";

let ctx: EngineTestCtx;
let conversation_id: string;

beforeAll(async () => {
  ctx = await createEngineCtx("run-result-card");
  const [row] = await ctx.testDb.db
    .insert(conversations)
    .values({ tenant_id: ctx.tenantId, status: "active" })
    .returning({ id: conversations.id });
  if (!row) throw new Error("conversation fixture");
  conversation_id = row.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

async function queuedRun(): Promise<string> {
  return createExecution(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    workflow_id: null,
    workflow_version_id: null,
    source_kind: "draft",
    source_ref: null,
    request_source: "chat",
  });
}

function open(execution_id: string) {
  return openRunResultCard(ctx.testDb.db, {
    tenant_id: ctx.tenantId,
    conversation_id,
    subject: {
      execution_id,
      workflow_id: null,
      workflow_name: "Berlin Wetter nach Tag",
      environment: "dev",
      status: "queued",
    },
  });
}

async function cardsOf(execution_id: string) {
  return ctx.testDb.db
    .select()
    .from(chatCards)
    .where(and(eq(chatCards.tenant_id, ctx.tenantId), eq(chatCards.subject_id, execution_id)));
}

describe("run result card", () => {
  test("the payload names the run and its phase follows the status", () => {
    expect(runResultPhase("running")).toBe("running");
    expect(runResultPhase("waiting_for_device")).toBe("running");
    expect(runResultPhase("succeeded")).toBe("final");
    expect(runResultPhase("failed")).toBe("final");
    expect(
      runResultPayload({
        execution_id: "e",
        workflow_id: null,
        workflow_name: "Report",
        environment: "prod",
        status: "queued",
      }),
    ).toEqual({
      execution_id: "e",
      workflow_id: null,
      workflow_name: "Report",
      environment: "prod",
      status: "queued",
      phase: "running",
    });
  });

  test("opening the card twice for one run keeps a single card", async () => {
    const execution_id = await queuedRun();
    const [first, second] = await Promise.all([open(execution_id), open(execution_id)]);
    expect(first?.id).toBeDefined();
    expect(second?.id).toBe(first?.id as string);
    const rows = await cardsOf(execution_id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe("result");
    expect(rows[0]?.state).toBe("open");
    expect(rows[0]?.payload).toMatchObject({ phase: "running", environment: "dev" });
  });

  test("a running card turns final when the run succeeds", async () => {
    const execution_id = await queuedRun();
    await open(execution_id);
    await markExecutionRunning(
      ctx.testDb.db,
      ctx.tenantId,
      execution_id,
      await databaseNow(ctx.testDb.db),
    );
    expect(
      await finalizeExecution(ctx.testDb.db, ctx.tenantId, execution_id, { type: "completed" }),
    ).toBe(true);
    const [card] = await cardsOf(execution_id);
    expect(card?.state).toBe("fulfilled");
    expect(card?.reason).toBe("run_finished");
    expect(card?.payload).toMatchObject({ phase: "final", status: "succeeded" });
  });

  test("a running card turns final when the run fails", async () => {
    const execution_id = await queuedRun();
    await open(execution_id);
    await finalizeExecution(ctx.testDb.db, ctx.tenantId, execution_id, { type: "failed" });
    const [card] = await cardsOf(execution_id);
    expect(card?.payload).toMatchObject({ phase: "final", status: "failed" });
  });

  test("a card opened after the run already ended starts final", async () => {
    const execution_id = await queuedRun();
    await finalizeExecution(ctx.testDb.db, ctx.tenantId, execution_id, { type: "completed" });
    const card = await open(execution_id);
    expect(card?.state).toBe("fulfilled");
    expect(card?.payload).toMatchObject({ phase: "final", status: "succeeded" });
  });

  test("a run without a chat card finishes without one", async () => {
    const execution_id = await queuedRun();
    await finalizeExecution(ctx.testDb.db, ctx.tenantId, execution_id, { type: "completed" });
    expect(await cardsOf(execution_id)).toHaveLength(0);
  });

  test("a run outside a conversation opens no card", async () => {
    const execution_id = await queuedRun();
    const card = await openRunResultCard(ctx.testDb.db, {
      tenant_id: ctx.tenantId,
      conversation_id: "",
      subject: {
        execution_id,
        workflow_id: null,
        workflow_name: null,
        environment: "dev",
        status: "queued",
      },
    });
    expect(card).toBeNull();
    expect(await cardsOf(execution_id)).toHaveLength(0);
  });
});
