import { expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/types.ts";
import {
  browserSessionCookie,
  signBrowserCsrf,
  signBrowserSession,
} from "../../auth/browser-session.ts";
import { upsertCredential } from "../../credentials/service.ts";
import {
  auditLog,
  connectors,
  sessions,
  users,
  workflowExecutionAuthorities,
  workflows,
  workflowVersions,
} from "../../db/schema/index.ts";
import { builtinRoleId, createRole, grantPermissionToRole } from "../../rbac/roles.ts";
import {
  app,
  browserHeaders,
  ctx,
  fixture,
  nextCounter,
  setupWorkflowAuthorities,
} from "./workflow-authorities-fixtures.ts";

setupWorkflowAuthorities();

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function prodReview(f: Fixture, headers = browserHeaders) {
  const response = await app.request(`${f.previewPath}?environment=prod`, { headers });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    digest: string;
    eligible_for_repeated_runs: boolean;
    suggested_bounds: { valid_from: string; valid_until: string; max_runs: number };
    environments: { prod: { possible: boolean; reasons: Array<{ code: string }> } };
    manifest: { issues: Array<{ code: string }> };
  };
}

async function connectorRow(id: string) {
  const [row] = await ctx.db.select().from(connectors).where(eq(connectors.id, id));
  return row;
}

async function versionCount(workflow_id: string) {
  return (
    await ctx.db
      .select({ id: workflowVersions.id })
      .from(workflowVersions)
      .where(eq(workflowVersions.workflow_id, workflow_id))
  ).length;
}

async function promotionAudits(connector_id: string) {
  return ctx.db
    .select()
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, AuditAction.CONNECTOR_ENVIRONMENT_PROMOTED),
        eq(auditLog.resource_id, connector_id),
      ),
    );
}

async function draft(f: Fixture) {
  await ctx.db
    .update(workflows)
    .set({ draft_version_id: f.version.id })
    .where(eq(workflows.id, f.workflow.id));
}

test("a public connector in Test can be approved for Production in one review", async () => {
  const f = await fixture();
  const review = await prodReview(f);
  expect(review.environments.prod).toEqual({ possible: true, reasons: [] });
  expect(review.manifest.issues.map((issue) => issue.code)).not.toContain("environment_mismatch");
  expect(review.eligible_for_repeated_runs).toBe(true);
  expect((await connectorRow(f.connector.id))?.environment).toBe("dev");
});

test("granting Production moves the public connector and activates the same version, audited", async () => {
  const f = await fixture();
  await draft(f);
  const review = await prodReview(f);
  const response = await app.request(`${f.base}/execution-authorities`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      execution_environment: "prod",
      expected_manifest_digest: review.digest,
      ...review.suggested_bounds,
      activation: { expected_current_version_id: null },
    }),
  });
  expect(response.status).toBe(201);
  const moved = await connectorRow(f.connector.id);
  expect(moved).toMatchObject({ id: f.connector.id, slug: f.connector.slug, environment: "prod" });
  const [workflow] = await ctx.db.select().from(workflows).where(eq(workflows.id, f.workflow.id));
  expect(workflow).toMatchObject({
    current_version_id: f.version.id,
    draft_version_id: null,
    lifecycle: "active",
  });
  expect(await versionCount(f.workflow.id)).toBe(1);
  const authorities = await ctx.db
    .select()
    .from(workflowExecutionAuthorities)
    .where(eq(workflowExecutionAuthorities.workflow_id, f.workflow.id));
  expect(authorities).toHaveLength(1);
  expect(authorities[0]).toMatchObject({
    workflow_version_id: f.version.id,
    execution_environment: "prod",
    effect_manifest_digest: review.digest,
  });
  const audits = await promotionAudits(f.connector.id);
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({
    actor_type: "user",
    actor_id: ctx.userId,
    result: "success",
    before: { connector_id: f.connector.id, environment: "dev" },
    after: { connector_id: f.connector.id, environment: "prod" },
    metadata: { strategy: "move", request_source: "workflow_activation" },
  });
  expect((await prodReview(f)).digest).toBe(review.digest);
  const listed = await app.request(`${f.base}/execution-authorities`, { headers: browserHeaders });
  expect(listed.status).toBe(200);
  const { items } = (await listed.json()) as { items: Array<Record<string, unknown>> };
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    workflow_version_id: f.version.id,
    state: "approved",
    active_version: true,
  });
});

test("activating a draft in Production moves the public connector without a new version", async () => {
  const f = await fixture();
  await draft(f);
  const review = await prodReview(f);
  const response = await app.request(`${f.base}/activate-draft`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      expected_current_version_id: null,
      expected_manifest_digest: review.digest,
      execution_environment: "prod",
    }),
  });
  expect(response.status).toBe(200);
  expect((await connectorRow(f.connector.id))?.environment).toBe("prod");
  expect(await versionCount(f.workflow.id)).toBe(1);
  const [workflow] = await ctx.db.select().from(workflows).where(eq(workflows.id, f.workflow.id));
  expect(workflow?.current_version_id).toBe(f.version.id);
  expect(await promotionAudits(f.connector.id)).toHaveLength(1);
});

test("a stale Production review rolls the move back", async () => {
  const f = await fixture();
  await draft(f);
  const response = await app.request(`${f.base}/activate-draft`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      expected_current_version_id: null,
      expected_manifest_digest: "0".repeat(64),
      execution_environment: "prod",
    }),
  });
  expect(response.status).toBe(409);
  expect((await connectorRow(f.connector.id))?.environment).toBe("dev");
  expect(await promotionAudits(f.connector.id)).toHaveLength(0);
});

test("a connector with a secret still needs its own promotion step", async () => {
  const f = await fixture();
  await ctx.db
    .update(connectors)
    .set({ auth_type: "bearer" })
    .where(eq(connectors.id, f.connector.id));
  await upsertCredential(
    {
      tenant_id: ctx.tenantId,
      connector_id: f.connector.id,
      environment: "dev",
      mode: "bearer",
      value: { mode: "bearer", token: "fixture-token" },
      actor_id: null,
    },
    ctx.db,
  );
  await draft(f);
  const review = await prodReview(f);
  expect(review.environments.prod.possible).toBe(false);
  expect(review.environments.prod.reasons.map((reason) => reason.code)).toEqual([
    "connector_missing",
  ]);
  expect(review.manifest.issues.map((issue) => issue.code)).toContain("environment_mismatch");
  await app.request(`${f.base}/activate-draft`, {
    method: "POST",
    headers: browserHeaders,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      expected_current_version_id: null,
      expected_manifest_digest: review.digest,
      execution_environment: "prod",
    }),
  });
  expect((await connectorRow(f.connector.id))?.environment).toBe("dev");
  expect(await promotionAudits(f.connector.id)).toHaveLength(0);
});

async function personHeaders(name: string, role: "member" | readonly string[]) {
  const n = nextCounter();
  const role_id =
    role === "member"
      ? await builtinRoleId(ctx.db, "member")
      : (await createRole(ctx.db, ctx.tenantId, `${name}-${n}`)).id;
  if (role !== "member")
    for (const permission of role)
      await grantPermissionToRole(ctx.db, ctx.tenantId, role_id, permission);
  const [user] = await ctx.db
    .insert(users)
    .values({ tenant_id: ctx.tenantId, email: `${name}-${n}@test.local`, role_id })
    .returning();
  if (!user) throw new Error("missing user fixture");
  const [session] = await ctx.db
    .insert(sessions)
    .values({
      tenant_id: ctx.tenantId,
      user_id: user.id,
      expires_at: new Date(Date.now() + 60 * 60_000), // allow-wall-clock: live browser fixture
      absolute_expires_at: new Date(Date.now() + 60 * 60_000), // allow-wall-clock: live browser fixture
    })
    .returning();
  if (!session) throw new Error("missing session fixture");
  const payload = { tenant_id: ctx.tenantId, user_id: user.id, session_id: session.id };
  return {
    user_id: user.id,
    headers: {
      cookie: browserSessionCookie(await signBrowserSession(payload)),
      "x-subkit-csrf": await signBrowserCsrf(payload),
      "content-type": "application/json",
    },
  };
}

async function activateInProduction(f: Fixture, headers: Record<string, string>) {
  const review = await prodReview(f);
  return app.request(`${f.base}/activate-draft`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      workflow_version_id: f.version.id,
      expected_current_version_id: null,
      expected_manifest_digest: review.digest,
      execution_environment: "prod",
    }),
  });
}

test("a person who may not approve the workflow cannot move its connector", async () => {
  const f = await fixture();
  await draft(f);
  const reader = await personHeaders("workflow-reader", ["workflow:read", "connector:read"]);
  const response = await activateInProduction(f, reader.headers);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ details: { required: "workflow:write" } });
  expect((await connectorRow(f.connector.id))?.environment).toBe("dev");
  expect(await promotionAudits(f.connector.id)).toHaveLength(0);
  const [workflow] = await ctx.db.select().from(workflows).where(eq(workflows.id, f.workflow.id));
  expect(workflow?.current_version_id).toBeNull();
});

test("a member who may approve the workflow moves its public connector with the approval", async () => {
  const f = await fixture();
  await draft(f);
  const member = await personHeaders("member-approver", "member");
  const response = await activateInProduction(f, member.headers);
  expect(response.status).toBe(200);
  expect((await connectorRow(f.connector.id))?.environment).toBe("prod");
  const audits = await promotionAudits(f.connector.id);
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({
    actor_type: "user",
    actor_id: member.user_id,
    metadata: { strategy: "move", request_source: "workflow_activation" },
  });
});
