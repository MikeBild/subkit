import { expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { auditLog, workflows } from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { jsonResponse } from "../../test-helpers/mock-http.ts";
import {
  app,
  browserHeaders,
  ctx,
  fixture,
  remote,
  setupWorkflowAuthorities,
} from "./workflow-authorities-fixtures.ts";

setupWorkflowAuthorities();

type Fixture = Awaited<ReturnType<typeof fixture>>;

let writes = 0;

async function confirmed() {
  const f = await fixture(remote.baseUrl);
  await ctx.db
    .update(workflows)
    .set({ draft_version_id: f.version.id })
    .where(eq(workflows.id, f.workflow.id));
  const review = await app.request(`${f.previewPath}?environment=prod`, {
    headers: browserHeaders,
  });
  expect(review.status).toBe(200);
  const { digest } = (await review.json()) as { digest: string };
  const granted = await app.request(`${f.base}/execution-authorities`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      execution_environment: "prod",
      expected_manifest_digest: digest,
      valid_from: f.body.valid_from,
      valid_until: null,
      max_runs: null,
      activation: { expected_current_version_id: null },
    }),
  });
  expect(granted.status).toBe(201);
  const authority = (await granted.json()) as { id: string };
  writes = 0;
  remote.setHandler((_, res) => {
    writes++;
    jsonResponse(res, 200, { ok: true });
  });
  return { ...f, authority_id: authority.id };
}

async function revoke(f: Fixture & { authority_id: string }) {
  const response = await app.request(`${f.base}/execution-authorities/${f.authority_id}/revoke`, {
    method: "POST",
    headers: browserHeaders,
  });
  expect(response.status).toBe(200);
}

function runNow(f: Fixture, key: string) {
  return app.request("/v1/executions", {
    method: "POST",
    headers: { ...browserHeaders, "x-subkit-environment": "prod" },
    body: JSON.stringify({
      source: "saved",
      workflow_id: f.workflow.id,
      version_id: f.version.id,
      hold_writes: false,
      idempotency_key: key,
    }),
  });
}

function rerun(id: string, body: Record<string, unknown> = {}) {
  return app.request(`/v1/executions/${id}/rerun`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify(body),
  });
}

test("the workflow detail names the confirmed production approval, as the list does", async () => {
  const f = await confirmed();
  const detail = await app.request(f.base, { headers: browserHeaders });
  expect(detail.status).toBe(200);
  const body = (await detail.json()) as { authority_environments?: unknown };
  const approved = {
    state: "approved",
    ready_for_new_run: true,
    authority_id: expect.any(String),
    valid_from: expect.any(String),
    workflow_version_id: f.version.id,
    version: 1,
    valid_until: null,
    max_runs: null,
    remaining_runs: null,
  };
  expect(body.authority_environments).toEqual({ dev: null, prod: approved });
  const list = await app.request("/v1/workflows?include_operating_status=true", {
    headers: browserHeaders,
  });
  const listed = (
    (await list.json()) as { items: Array<{ id: string; authority_environments: unknown }> }
  ).items.find((item) => item.id === f.workflow.id);
  expect(listed?.authority_environments).toEqual({ dev: null, prod: approved });
  await revoke(f);
  const after = (await (await app.request(f.base, { headers: browserHeaders })).json()) as {
    authority_environments: { prod: { state: string; ready_for_new_run: boolean } };
  };
  expect(after.authority_environments.prod).toMatchObject({
    state: "revoked",
    ready_for_new_run: false,
  });
});

for (const askFirst of [false, true]) {
  test(`run now sends the confirmed version's write in production with ask-first ${askFirst ? "on" : "off"}; revoked runs nothing`, async () => {
    await writeSetupPreferences(
      ctx.db,
      { tenant_id: ctx.tenantId, user_id: ctx.userId },
      { ask_before_writing: askFirst },
    );
    const f = await confirmed();
    const first = await runNow(f, `run-now-${askFirst}`);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ status: "succeeded", hold_writes: false });
    expect(writes).toBe(1);
    await revoke(f);
    const refused = await runNow(f, `run-now-revoked-${askFirst}`);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "execution_authority_revoked" });
    expect(writes).toBe(1);
    await writeSetupPreferences(
      ctx.db,
      { tenant_id: ctx.tenantId, user_id: ctx.userId },
      { ask_before_writing: false },
    );
  });
}

test("a held rerun is sent once under the approval; a sent run's rerun stays held", async () => {
  const f = await confirmed();
  const sent = (await (await runNow(f, "held-release-first")).json()) as { execution_id: string };
  expect(writes).toBe(1);
  const repeat = await rerun(sent.execution_id, { hold_writes: false });
  expect(repeat.status).toBe(200);
  expect(await repeat.json()).toMatchObject({ hold_writes: true });
  const heldResponse = await rerun(sent.execution_id);
  expect(heldResponse.status).toBe(200);
  const held = (await heldResponse.json()) as { execution_id: string; hold_writes: boolean };
  expect(held.hold_writes).toBe(true);
  expect(writes).toBe(1);
  const released = await rerun(held.execution_id, { hold_writes: false });
  expect(released.status).toBe(200);
  const releasedBody = (await released.json()) as { execution_id: string };
  expect(releasedBody).toMatchObject({ status: "succeeded", hold_writes: false });
  expect(writes).toBe(2);
  const again = await rerun(held.execution_id, { hold_writes: false });
  expect(again.status).toBe(200);
  expect(await again.json()).toMatchObject({
    execution_id: releasedBody.execution_id,
    idempotent_replay: true,
  });
  expect(writes).toBe(2);
  const stillHeld = (await (await rerun(sent.execution_id)).json()) as { execution_id: string };
  await revoke(f);
  const refused = await rerun(stillHeld.execution_id, { hold_writes: false });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ code: "execution_authority_revoked" });
  expect(writes).toBe(2);
});

test("run statistics count a run whose writes were held as held, not as succeeded", async () => {
  const f = await confirmed();
  const sent = (await (await runNow(f, "stats-sent")).json()) as { execution_id: string };
  expect((await rerun(sent.execution_id)).status).toBe(200);
  const from = new Date((await databaseNow(ctx.db)).getTime() - 24 * 60 * 60_000);
  const query = new URLSearchParams({
    bucket: "day",
    from: from.toISOString(),
    group_by: "workflow_id,outcome",
    workflow_id: f.workflow.id,
    fill: "none",
  });
  const response = await app.request(`/v1/stats/executions?${query}`, { headers: browserHeaders });
  expect(response.status).toBe(200);
  const { groups } = (await response.json()) as {
    groups: Array<{ key: Record<string, string>; totals: { executions: number } }>;
  };
  const counts = Object.fromEntries(
    groups.map((group) => [group.key.outcome, group.totals.executions]),
  );
  expect(counts).toEqual({ succeeded: 1, held: 1 });
});

test("a grant from the workflow page names the click as its approval source in the audit", async () => {
  const f = await confirmed();
  const [row] = await ctx.db
    .select({ metadata: auditLog.metadata })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tenant_id, ctx.tenantId),
        eq(auditLog.action, "workflow.authority_granted"),
        eq(auditLog.resource_id, f.authority_id),
      ),
    );
  expect(row?.metadata).toMatchObject({ approval_source: "click" });
});

test("after a revoke the grant dialog names a former approval, not an existing one", async () => {
  const f = await confirmed();
  const recommended = async () => {
    const preview = await app.request(`${f.previewPath}?environment=prod`, {
      headers: browserHeaders,
    });
    expect(preview.status).toBe(200);
    return ((await preview.json()) as { recommended_environment: unknown }).recommended_environment;
  };
  expect(await recommended()).toEqual({ environment: "prod", reason: "existing_approval" });
  await revoke(f);
  expect(await recommended()).toEqual({ environment: "prod", reason: "previous_approval" });
});
