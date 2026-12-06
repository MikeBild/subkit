import { expect, test } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { toolApprovals } from "../db/schema/index.ts";
import { consumeApproval, grantApproval } from "./approval.ts";
import {
  approvalRow,
  nextId,
  principalIn,
  seedApproval,
  seedGrantedApproval,
  tenant_id,
  testDb,
  useApprovalDb,
} from "./approval-fixtures.ts";

useApprovalDb();

test("an approval granted a quarter of an hour ago still runs the call it approved", async () => {
  const principal = principalIn(tenant_id);
  const approval_id = nextId();
  await seedGrantedApproval({ principal, approval_id, args: { task: "durable-workflows-daily" } });
  await testDb.db
    .update(toolApprovals)
    .set({
      granted_at: sql`${toolApprovals.granted_at} - interval '15 minutes'`,
      expires_at: sql`${toolApprovals.expires_at} - interval '15 minutes'`,
    })
    .where(eq(toolApprovals.id, approval_id));
  const claim = await consumeApproval({
    db: testDb.db,
    principal,
    approval_id,
    tool: "run_workflow",
    surface: "mcp",
    via: "mcp",
  });
  expect(claim.ok ? "claimed" : claim.code).toBe("claimed");
});

test("granting an approval does not shorten the time the request was valid for", async () => {
  const principal = principalIn(tenant_id);
  const approval_id = nextId();
  await seedApproval({ principal, approval_id });
  const requested = await approvalRow(approval_id);
  const granted = await grantApproval({
    db: testDb.db,
    approval_id,
    tenant_id,
    granted_by_user_id: principal.id,
    via: "portal",
  });
  expect(granted.ok).toBe(true);
  const after = await approvalRow(approval_id);
  expect(after?.expires_at.getTime()).toBeGreaterThanOrEqual(
    requested?.expires_at.getTime() ?? Number.POSITIVE_INFINITY,
  );
});
