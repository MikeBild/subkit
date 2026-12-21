import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { auditLog, taskRuns } from "../../db/schema/index.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { confirmedSetupRun } from "../persistence/setup-confirmation.ts";
import {
  ctx,
  NOW,
  ownedTask,
  recordingDeps,
  started,
  useTaskDb,
  type Workspace,
  workspace,
} from "./fixtures.ts";

const FILE = `${import.meta.dir}/../../db/migrations/0067_task_run_setup_confirmation.sql`;
const BACKFILL = readFileSync(FILE, "utf8")
  .split("--> statement-breakpoint")
  .map((statement) => statement.trim())
  .find((statement) => statement.includes('UPDATE "task_runs"'));

const nextUuid = createDeterministicUuidFactory(0x5e7c0f);

useTaskDb("task_run_setup_confirmation_migration");

test("the migration adds both columns and the index of confirmed runs per setup", () => {
  const text = readFileSync(FILE, "utf8");
  expect(text).toContain('ADD COLUMN "result_basis_run_id" uuid');
  expect(text).toContain('ADD COLUMN "result_rejected_at" timestamp with time zone');
  expect(text).toContain('CREATE INDEX "task_runs_tenant_task_fingerprint_confirmed_idx"');
  expect(BACKFILL).toBeDefined();
});

describe("carrying rejections over from the audit trail", () => {
  async function setup() {
    const db = ctx.db;
    const w: Workspace = await workspace();
    const task = await ownedTask(w);
    const owner = w.owner;
    const tenant = { id: w.tenant_id };
    async function run(
      values: Partial<typeof taskRuns.$inferInsert> & { state: "completed" | "result_ready" },
    ): Promise<typeof taskRuns.$inferSelect> {
      const opened = await started(w, task, recordingDeps().deps);
      const [row] = await db
        .update(taskRuns)
        .set({ ended_at: values.state === "completed" ? NOW : null, ...values })
        .where(and(eq(taskRuns.tenant_id, w.tenant_id), eq(taskRuns.id, opened.id)))
        .returning();
      if (!row) throw new Error("seed run failed");
      return row;
    }
    async function rejectedInAudit(run_id: string, ts: Date): Promise<void> {
      await db.insert(auditLog).values({
        id: nextUuid(),
        ts,
        tenant_id: w.tenant_id,
        actor_type: "user",
        actor_id: owner.id,
        action: "task_run.resumed",
        resource_type: "task_run",
        resource_id: run_id,
        result: "success",
        metadata: { task_id: task.id, task_run_id: run_id, reason_code: "result_rejected" },
      });
    }
    return { db, tenant, owner, task, run, rejectedInAudit };
  }

  test("a result sent back after the confirmation stops the confirmation from carrying later runs", async () => {
    const { db, owner, run, rejectedInAudit } = await setup();
    const confirmed = await run({
      state: "completed",
      completed_at: new Date("2026-12-07T08:00:00Z"),
      completed_by: owner.id,
    });
    const sentBack = await run({
      state: "result_ready",
      result_ready_at: new Date("2026-12-14T08:30:00Z"),
    });
    await rejectedInAudit(sentBack.id, new Date("2026-12-14T09:00:00Z"));
    const later = await run({ state: "result_ready", result_ready_at: NOW });

    expect(await confirmedSetupRun(db, later)).toBe(confirmed.id);
    await db.execute(sql.raw(BACKFILL ?? ""));

    const [reread] = await db.select().from(taskRuns).where(eq(taskRuns.id, sentBack.id));
    expect(reread?.result_rejected_at?.toISOString()).toBe("2026-12-14T09:00:00.000Z");
    expect(await confirmedSetupRun(db, later)).toBeNull();
    expect(await confirmedSetupRun(db, reread!)).toBeNull();
  });

  test("a rejection before the confirmation leaves the confirmation in force", async () => {
    const { db, owner, run, rejectedInAudit } = await setup();
    const sentBack = await run({
      state: "completed",
      completed_at: new Date("2026-12-07T10:00:00Z"),
      completed_by: owner.id,
    });
    await rejectedInAudit(sentBack.id, new Date("2026-12-07T09:00:00Z"));
    const later = await run({ state: "result_ready", result_ready_at: NOW });

    await db.execute(sql.raw(BACKFILL ?? ""));
    expect(await confirmedSetupRun(db, later)).toBe(sentBack.id);
  });

  test("runs without a rejection on record keep an empty mark, also in another workspace", async () => {
    const first = await setup();
    const second = await setup();
    const plain = await first.run({
      state: "completed",
      completed_at: NOW,
      completed_by: first.owner.id,
    });
    const elsewhere = await second.run({ state: "result_ready", result_ready_at: NOW });
    await second.rejectedInAudit(elsewhere.id, NOW);

    await first.db.execute(sql.raw(BACKFILL ?? ""));
    const [kept] = await first.db
      .select({ at: taskRuns.result_rejected_at })
      .from(taskRuns)
      .where(and(eq(taskRuns.tenant_id, first.tenant.id), eq(taskRuns.id, plain.id)));
    expect(kept?.at).toBeNull();
    const [marked] = await first.db
      .select({ at: taskRuns.result_rejected_at })
      .from(taskRuns)
      .where(and(eq(taskRuns.tenant_id, second.tenant.id), eq(taskRuns.id, elsewhere.id)));
    expect(marked?.at).toBeInstanceOf(Date);
  });
});
