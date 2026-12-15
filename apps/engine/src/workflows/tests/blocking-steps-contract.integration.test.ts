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

beforeAll(async () => {
  ctx = await createEngineCtx("blocking-steps-contract");
});

afterAll(async () => {
  await ctx.cleanup();
});

const STEPS = [
  {
    kind: "request",
    id: "list_reports",
    method: "GET",
    url: "https://mail.example.test/v1/users/me/messages",
    query: { maxResults: "20" },
    pagination: {
      strategy: "cursor",
      cursor_request_param: "pageToken",
      cursor_response_path: "$.nextPageToken",
      max_pages: 3,
    },
  },
  {
    kind: "request",
    id: "read_reports",
    method: "GET",
    for_each: "(sourceData) => sourceData.list_reports.data.messages ?? []",
    url: "https://mail.example.test/v1/users/me/messages/${item.id}",
  },
  {
    kind: "request",
    id: "commits",
    method: "GET",
    url: "https://code.example.test/repos/acme/repo/commits",
    query: { since: "${scope.list_reports.data.resultSizeEstimate}" },
  },
  {
    kind: "request",
    id: "send_report",
    method: "POST",
    url: "https://mail.example.test/v1/users/me/messages/send",
    body: { raw: "${scope.commits.data}" },
  },
  {
    kind: "request",
    id: "bounded_read",
    method: "GET",
    url: "https://code.example.test/repos/acme/repo",
  },
];

test("readiness, diagnosis and the authority preview name the same blocking steps with the same codes", async () => {
  const { workflow_id, version_id } = await createWorkflowRow(ctx, {
    name: "Daily repo report",
    slug: "daily-repo-report-contract",
    steps: STEPS,
  });
  const db = ctx.testDb.db;

  const diagnosis = await diagnoseWorkflow(db, ctx.tenantId, workflow_id, "dev", { version_id });
  expect(diagnosis).not.toBeNull();
  const diagnosed = new Map<string, Set<string>>();
  for (const entry of diagnosis?.diagnoses ?? []) {
    const step = (entry.subject as { step_id?: string }).step_id;
    if (!step) continue;
    diagnosed.set(step, (diagnosed.get(step) ?? new Set()).add(entry.code));
  }
  expect(diagnosed.get("list_reports")).toEqual(new Set(["pagination_without_boundary"]));
  expect(diagnosed.get("send_report")).toEqual(new Set(["no_boundary"]));

  const readiness = await inspectAutomationReadiness(
    db,
    ctx.tenantId,
    { id: workflow_id, current_version_id: version_id },
    "dev",
  );
  expect(readiness.state).toBe("repair_required");
  const readinessSteps = new Set(readiness.issues.map((issue) => issue.step_id));
  expect([...readinessSteps].sort()).toEqual([...diagnosed.keys()].sort());
  for (const issue of readiness.issues)
    expect(diagnosed.get(issue.step_id ?? "")?.has(issue.code)).toBe(true);
  const guidanceSteps = new Set(readiness.repair_guidance.map((entry) => entry.step_id));
  expect([...guidanceSteps].sort()).toEqual([...diagnosed.keys()].sort());
  for (const entry of readiness.repair_guidance)
    expect(diagnosed.get(entry.step_id ?? "")?.has(entry.code)).toBe(true);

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
  const previewSteps = new Set([
    ...preview.request_refusals.map((entry) => entry.step_id),
    ...preview.manifest.issues
      .map((issue) => (issue as { step_id?: string }).step_id)
      .filter((step): step is string => typeof step === "string"),
  ]);
  expect([...previewSteps].sort()).toEqual([...diagnosed.keys()].sort());
  expect(diagnosed.has("bounded_read")).toBe(false);
}, 30_000);
