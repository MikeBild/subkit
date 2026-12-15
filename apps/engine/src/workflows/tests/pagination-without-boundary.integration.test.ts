import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  createEngineCtx,
  createWorkflowRow,
  type EngineTestCtx,
} from "../../execution/tests/setup.ts";
import { inspectAutomationReadiness } from "../automation-readiness.ts";
import { previewWorkflowAuthority } from "../execution-authorities.ts";
import { diagnoseWorkflow } from "../gate-diagnosis.ts";

let ctx: EngineTestCtx;
let sequence = 0;

beforeAll(async () => {
  ctx = await createEngineCtx("pagination-without-boundary");
});

afterAll(async () => {
  await ctx.cleanup();
});

function listMessages(extra: Record<string, unknown>) {
  return createWorkflowRow(ctx, {
    name: "Mailbox list",
    slug: `mailbox-list-${++sequence}`,
    steps: [
      {
        kind: "request",
        id: "list_messages",
        method: "GET",
        url: "https://mail.example.test/v1/users/me/messages",
        query: { maxResults: "50" },
        pagination: {
          strategy: "cursor",
          cursor_request_param: "pageToken",
          cursor_response_path: "$.nextPageToken",
          max_pages: 3,
        },
        ...extra,
      },
    ],
  });
}

test("a paging step without boundary gets its own code, not a generic dynamic request", async () => {
  const { workflow_id, version_id } = await listMessages({});
  const db = ctx.testDb.db;
  const preview = await previewWorkflowAuthority(
    {
      tenant_id: ctx.tenantId,
      workflow_id,
      workflow_version_id: version_id,
      execution_environment: "dev",
    },
    db,
  );
  expect(preview.eligible_for_repeated_runs).toBe(false);
  expect(preview.request_refusals).toContainEqual({
    step_id: "list_messages",
    reason: "pagination_without_boundary",
  });

  const diagnosis = await diagnoseWorkflow(db, ctx.tenantId, workflow_id, "dev", { version_id });
  const codes = (diagnosis?.diagnoses ?? []).map((entry) => entry.code);
  expect(codes).toContain("pagination_without_boundary");
  expect(codes).not.toContain("dynamic_request");

  const readiness = await inspectAutomationReadiness(
    db,
    ctx.tenantId,
    { id: workflow_id, current_version_id: version_id },
    "dev",
  );
  expect(readiness.state).toBe("repair_required");
  expect(readiness.issues).toContainEqual({
    step_id: "list_messages",
    code: "pagination_without_boundary",
  });
  const guidance = readiness.repair_guidance.find((entry) => entry.step_id === "list_messages");
  expect(guidance?.code).toBe("pagination_without_boundary");
  expect(guidance?.instruction).toContain("drop `pagination`");
  expect(guidance?.instruction).toContain("`pagination.max_pages`");
});

test("the same step with a boundary is not reported as unbounded paging", async () => {
  const { workflow_id, version_id } = await listMessages({
    boundary: { variables: {}, max_body_bytes: 0, max_calls: 1 },
  });
  const preview = await previewWorkflowAuthority(
    {
      tenant_id: ctx.tenantId,
      workflow_id,
      workflow_version_id: version_id,
      execution_environment: "dev",
    },
    ctx.testDb.db,
  );
  expect(preview.request_refusals.map((entry) => entry.reason)).not.toContain(
    "pagination_without_boundary",
  );
  expect(preview.manifest.issues.map((issue) => issue.code)).not.toContain("dynamic_request");
});
