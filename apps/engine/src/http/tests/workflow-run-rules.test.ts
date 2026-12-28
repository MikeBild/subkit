import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import type { ToolContext } from "../../conversations/tools/index.ts";
import type { TurnSignals } from "../../conversations/tools/sdk-wrap/state.ts";
import { buildSyntheticWorkflowTools } from "../../conversations/tools/sdk-wrap/synthetic-workflow-tools.ts";
import {
  connectors,
  conversations,
  tenants,
  toolApprovals,
  users,
  workflows,
  workflowsSchedules,
} from "../../db/schema/index.ts";
import { readApprovalClasses } from "../../identity/index.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { jsonResponse } from "../../test-helpers/mock-http.ts";
import { decryptPreview } from "../../tools/approval-portal.ts";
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
type Confirmed = Fixture & { authority_id: string };

interface RunRow {
  rule_id: string;
  workflow_id: string;
  workflow_name: string;
  version: number | null;
  state: string;
  confirmed_by: string | null;
  until: string | null;
  reads: string[];
  writes: string[];
  targets: string[];
  reasons: Array<{ kind: string; target?: string }>;
}

let writes = 0;

async function grant(
  f: Fixture,
  environment: "dev" | "prod",
  window: { valid_from: string; valid_until: string | null } = {
    valid_from: f.body.valid_from,
    valid_until: null,
  },
) {
  await ctx.db
    .update(workflows)
    .set({ draft_version_id: f.version.id })
    .where(eq(workflows.id, f.workflow.id));
  const review = await app.request(`${f.previewPath}?environment=${environment}`, {
    headers: browserHeaders,
  });
  expect(review.status).toBe(200);
  const { digest } = (await review.json()) as { digest: string };
  const granted = await app.request(`${f.base}/execution-authorities`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      execution_environment: environment,
      expected_manifest_digest: digest,
      ...window,
      max_runs: null,
      activation: { expected_current_version_id: null },
    }),
  });
  expect(granted.status).toBe(201);
  return ((await granted.json()) as { id: string }).id;
}

async function confirmed(window?: Parameters<typeof grant>[2]): Promise<Confirmed> {
  const f = await fixture(remote.baseUrl);
  const authority_id = await grant(f, "prod", window);
  writes = 0;
  remote.setHandler((_, res) => {
    writes++;
    jsonResponse(res, 200, { ok: true });
  });
  return { ...f, authority_id };
}

async function revoke(f: Confirmed) {
  const response = await app.request(`${f.base}/execution-authorities/${f.authority_id}/revoke`, {
    method: "POST",
    headers: browserHeaders,
  });
  expect(response.status).toBe(200);
}

function runNow(f: Fixture, key: string, hold_writes: boolean) {
  return app.request("/v1/executions", {
    method: "POST",
    headers: { ...browserHeaders, "x-subkit-environment": "prod" },
    body: JSON.stringify({
      source: "saved",
      workflow_id: f.workflow.id,
      version_id: f.version.id,
      hold_writes,
      idempotency_key: key,
    }),
  });
}

async function runRows(): Promise<RunRow[]> {
  const response = await app.request("/v1/workspace/approval-rules", { headers: browserHeaders });
  expect(response.status).toBe(200);
  return ((await response.json()) as { runs?: RunRow[] }).runs ?? [];
}

async function rowOf(f: Fixture) {
  return (await runRows()).find((row) => row.workflow_id === f.workflow.id);
}

async function allowRunsClass() {
  const modes = await readApprovalClasses(ctx.db, ctx.tenantId);
  await ctx.db
    .update(tenants)
    .set({ approval_classes: { ...modes, runs: "allow" } })
    .where(eq(tenants.id, ctx.tenantId));
  expect((await readApprovalClasses(ctx.db, ctx.tenantId)).runs).toBe("allow");
}

test("AC-1: a confirmed production version is a Run row with who confirmed it and what it covers; dev stays out", async () => {
  const f = await confirmed();
  const [person] = await ctx.db
    .select({ name: users.display_name, email: users.email })
    .from(users)
    .where(eq(users.id, ctx.userId));
  const row = await rowOf(f);
  expect(row).toMatchObject({
    rule_id: f.authority_id,
    workflow_name: f.workflow.name,
    version: 1,
    state: "confirmed",
    confirmed_by: person?.name || person?.email,
    until: null,
    reads: [],
    writes: [`${remote.baseUrl}/messages`],
    targets: [`${remote.baseUrl}/messages`],
    reasons: [],
  });
  const dev = await fixture(remote.baseUrl);
  await grant(dev, "dev");
  expect(await rowOf(dev)).toBeUndefined();
});

test("AC-2: Revoke ends the approval, the Run row leaves, the next run writes nothing and waits as held", async () => {
  const f = await confirmed();
  await revoke(f);
  expect(await rowOf(f)).toBeUndefined();
  const refused = await runNow(f, "run-rules-revoked-live", false);
  expect(refused.status).toBe(409);
  const held = await runNow(f, "run-rules-revoked-held", true);
  expect(held.status).toBe(200);
  const run = (await held.json()) as { execution_id: string; hold_writes: boolean };
  expect(run.hold_writes).toBe(true);
  expect(writes).toBe(0);
  const listed = await app.request("/v1/executions?held_effects=true&limit=50", {
    headers: browserHeaders,
  });
  const items = ((await listed.json()) as { items: Array<{ id: string }> }).items;
  expect(items.filter((item) => item.id === run.execution_id)).toHaveLength(1);
});

test("AC-3: a changed write target makes the Run row ask again and name the new target", async () => {
  const f = await confirmed();
  const moved = "https://elsewhere.example.test/api";
  await ctx.db.update(connectors).set({ base_url: moved }).where(eq(connectors.id, f.connector.id));
  const row = await rowOf(f);
  expect(row).toMatchObject({ rule_id: f.authority_id, state: "asks_again" });
  expect(row?.reasons).toContainEqual({ kind: "new_write", target: `${moved}/messages` });
});

async function runInChat(f: Fixture) {
  await ctx.db.update(workflows).set({ is_tool: true }).where(eq(workflows.id, f.workflow.id));
  await ctx.db.insert(workflowsSchedules).values({
    tenant_id: ctx.tenantId,
    workflow_id: f.workflow.id,
    cron: "0 8 * * *",
    execution_mode: "prod",
  });
  const [conversation] = await ctx.db
    .insert(conversations)
    .values({ tenant_id: ctx.tenantId, owner_id: ctx.userId, status: "active" })
    .returning();
  if (!conversation) throw new Error("missing conversation");
  const principal: ResolvedPrincipal = {
    provider: "test",
    kind: "user",
    id: ctx.userId,
    tenant_id: ctx.tenantId,
    roles: ["admin"],
  };
  const signals = {
    step: 0,
    toolChain: Promise.resolve(),
    toolInvocationCount: new Map(),
    toolLastErrorHash: new Map(),
    toolArgsRepeat: new Map(),
    toolValidationFingerprint: new Map(),
    toolErrorCodeRepeat: new Map(),
    totalLoopWarnings: 0,
    consecutiveFailures: 0,
    lastAssistantText: "",
    lastExecutionSuccess: null,
    pendingChildToolCallIds: [],
    pendingChildElicitationIds: [],
  } as TurnSignals;
  const toolCtx = {
    db: ctx.db,
    tenant_id: ctx.tenantId,
    conversation_id: conversation.id,
    actor_id: ctx.userId,
    connector_id: null,
    workflow_id: null,
    engineClient: {} as ToolContext["engineClient"],
    getDraft: () => ({ workflow: { name: "draft", steps: [] } as never }),
    setDraft: async () => {},
    onLog: () => {},
  } as ToolContext;
  const tools = await buildSyntheticWorkflowTools({
    db: ctx.db,
    principal,
    ctx: toolCtx,
    signals,
    events: [],
  });
  const tool = tools[`wf_${f.workflow.slug}`];
  if (!tool?.execute) throw new Error("missing workflow tool");
  await tool.execute({}, { toolCallId: `run-rules-${f.workflow.id}`, messages: [], context: {} });
  const open = await ctx.db
    .select()
    .from(toolApprovals)
    .where(eq(toolApprovals.tenant_id, ctx.tenantId));
  return open
    .filter((row) => row.tool === `wf_${f.workflow.slug}` && row.consumed_at === null)
    .map((row) => decryptPreview(row)?.action?.confirmation_reason);
}

test("AC-2, AC-4: after Revoke a run asks again: one held run, one open confirmation naming the Run row", async () => {
  const f = await confirmed();
  await revoke(f);
  const reasons = await runInChat(f);
  expect(reasons).toEqual([
    {
      class: "run",
      rule_id: f.authority_id,
      scope: "workflow",
      change_url: `/cockpit/settings?area=rules&rule_id=${f.authority_id}`,
    },
  ]);
  expect(writes).toBe(0);
  const listed = await app.request(
    `/v1/executions?held_effects=true&limit=50&workflow_id=${f.workflow.id}`,
    { headers: browserHeaders },
  );
  const items = ((await listed.json()) as { items: Array<{ workflow_id: string | null }> }).items;
  expect(items.filter((item) => item.workflow_id === f.workflow.id)).toHaveLength(1);
});

test("AC-4: a workflow that was never confirmed names the workflow as its Run rule", async () => {
  const f = await fixture(remote.baseUrl);
  await ctx.db
    .update(workflows)
    .set({ lifecycle: "active", current_version_id: f.version.id })
    .where(eq(workflows.id, f.workflow.id));
  expect(await runInChat(f)).toEqual([
    {
      class: "run",
      rule_id: f.workflow.id,
      scope: "workflow",
      change_url: `/cockpit/settings?area=rules&rule_id=${f.workflow.id}`,
    },
  ]);
});

const states: Array<[string, (f: Confirmed) => Promise<void>]> = [
  ["unconfirmed", async () => {}],
  ["revoked", revoke],
  ["expired", async () => Bun.sleep(2_500)],
  [
    "invalidated",
    async (f) => {
      await ctx.db
        .update(connectors)
        .set({ base_url: "https://changed.example.test/api" })
        .where(eq(connectors.id, f.connector.id));
    },
  ],
];

for (const [state, into] of states) {
  test(`AC-5: with runs=allow an ${state} version still starts no live run and writes nothing`, async () => {
    await allowRunsClass();
    let f: Confirmed;
    if (state === "unconfirmed") {
      const plain = await fixture(remote.baseUrl);
      await ctx.db
        .update(workflows)
        .set({ lifecycle: "active", current_version_id: plain.version.id })
        .where(eq(workflows.id, plain.workflow.id));
      f = { ...plain, authority_id: "" };
      writes = 0;
      remote.setHandler((_, res) => {
        writes++;
        jsonResponse(res, 200, { ok: true });
      });
    } else if (state === "expired") {
      const now = await databaseNow(ctx.db);
      f = await confirmed({
        valid_from: now.toISOString(),
        valid_until: new Date(now.getTime() + 2_000).toISOString(),
      });
      await into(f);
    } else {
      f = await confirmed();
      await into(f);
    }
    const live = await runNow(f, `run-rules-allow-${state}`, false);
    expect(live.status).toBe(409);
    const held = await runNow(f, `run-rules-allow-${state}-held`, true);
    expect(held.status).toBe(200);
    const run = (await held.json()) as { execution_id: string; hold_writes: boolean };
    expect(run.hold_writes).toBe(true);
    const rerun = await app.request(`/v1/executions/${run.execution_id}/rerun`, {
      method: "POST",
      headers: browserHeaders,
      body: JSON.stringify({ hold_writes: false }),
    });
    if (rerun.status === 200) expect(await rerun.json()).toMatchObject({ hold_writes: true });
    else expect(rerun.status).toBe(409);
    expect(writes).toBe(0);
    if (state !== "unconfirmed" && state !== "revoked")
      expect((await rowOf(f))?.state).toBe("asks_again");
  });
}
