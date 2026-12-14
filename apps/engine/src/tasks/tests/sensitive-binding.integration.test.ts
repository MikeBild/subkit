import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { createTask, updateTask } from "../index.ts";
import { sensitiveBoundWorkflows } from "../persistence/sensitive-bindings.ts";
import { taskInput } from "./fixtures.ts";
import { taskGrantFixtures } from "./grants-fixtures.ts";

let ctx: TestDb;
const f = taskGrantFixtures({
  get ctx() {
    return ctx;
  },
});

beforeAll(async () => {
  ctx = await createTestDb("task_sensitive_binding");
});

afterAll(async () => {
  await ctx.cleanup();
});

function bound(workflow_ids: string[]) {
  return taskInput({
    bindings: { workflow_ids, connector_ids: [], skill_slugs: [], web_search: false },
  });
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { code?: unknown; details?: unknown; message: string };
  }
  throw new Error("expected a refusal");
}

test("a task that binds a confidential workflow is refused when it is created or updated", async () => {
  const tenant = await f.tenant();
  const owner = await f.person(tenant.id, "member");
  const plain = await f.workflow(tenant.id);
  const sensitive = await f.workflow(tenant.id, { extra: { execution_privacy: "sensitive" } });
  const base = { locale: "de" as const, tenant_id: tenant.id, principal: owner.principal };

  const created = await refusal(
    createTask({ ...base, input: bound([plain.id, sensitive.id]) }, ctx.db),
  );
  expect(created.details).toEqual({
    code: "task_workflow_sensitive",
    workflow_ids: [sensitive.id],
  });
  expect(created.message).toContain("cannot start a confidential workflow");

  const task = await createTask({ ...base, input: bound([plain.id]) }, ctx.db);
  const updated = await refusal(
    updateTask(
      {
        tenant_id: tenant.id,
        principal: owner.principal,
        task_id: task.id,
        input: { ...bound([sensitive.id]), expected_revision: task.revision },
      },
      ctx.db,
    ),
  );
  expect(updated.details).toEqual({
    code: "task_workflow_sensitive",
    workflow_ids: [sensitive.id],
  });
});

test("only confidential workflows of the tenant are reported", async () => {
  const tenant = await f.tenant();
  const other = await f.tenant();
  const plain = await f.workflow(tenant.id);
  const sensitive = await f.workflow(tenant.id, { extra: { execution_privacy: "sensitive" } });
  const foreign = await f.workflow(other.id, { extra: { execution_privacy: "sensitive" } });
  expect(await sensitiveBoundWorkflows(ctx.db, tenant.id, [])).toEqual([]);
  const found = await sensitiveBoundWorkflows(ctx.db, tenant.id, [
    plain.id,
    sensitive.id,
    foreign.id,
  ]);
  expect(found.map((w) => w.id)).toEqual([sensitive.id]);
});
