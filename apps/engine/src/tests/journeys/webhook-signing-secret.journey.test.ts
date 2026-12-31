import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, createHmac } from "node:crypto";
import type { Transport } from "@modelcontextprotocol/client";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { and, asc, eq } from "drizzle-orm";
import { _drainAuditWritesForTests } from "../../audit/audit.ts";
import { buildWorkflowUsage } from "../../conversations/tools/usage-guidance.ts";
import { apiKeys, auditLog, tenants, users, webhooksInbound } from "../../db/schema/index.ts";
import {
  createDeterministicHexFactory,
  createDeterministicUuidFactory,
} from "../../test-helpers/determinism/ids.ts";
import { captureLogLines } from "./invariants.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

const FIRST_SECRET = "test-only-first-sender-signing-key";
const SECOND_SECRET = "test-only-second-sender-signing-key";
const OTHER_SECRET = "test-only-refused-signing-key";

const hex = createDeterministicHexFactory(0x51_6e_13);
const uuid = createDeterministicUuidFactory(0x51_6e_14);

interface Hook {
  id: string;
  slug: string;
  verifier: string;
  secret_missing: boolean;
}

let ctx: JourneyCtx;
let client: Client;
let otherTenantKey = "";
let endUserKey = "";
let logs: ReturnType<typeof captureLogLines>;
const answers: string[] = [];

async function seedKey(tenant_id: string, role_id: string, label: string): Promise<string> {
  const [user] = await ctx.db
    .insert(users)
    .values({ tenant_id, email: `${label}@test.local`, role_id })
    .returning();
  if (!user) throw new Error(`seed ${label} failed`);
  const key = `wf_live_${hex(24).slice(0, 32)}`;
  await ctx.db.insert(apiKeys).values({
    tenant_id,
    user_id: user.id,
    prefix: key.slice(0, 12),
    token_sha256: createHash("sha256").update(key).digest("hex"),
    scopes: ["*"],
  });
  return key;
}

function definition(slug: string, verify: string, events: string[], expression = "return input;") {
  return {
    name: slug,
    slug,
    steps: [{ id: "noop", kind: "transform", language: "javascript", expression }],
    trigger: { kind: "webhook", source: "sender", events, verify },
  };
}

async function saveWorkflow(slug: string, verify: string, events: string[] = []): Promise<string> {
  const res = await journeyFetch(ctx, "/v1/workflows", {
    method: "POST",
    body: JSON.stringify(definition(slug, verify, events)),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function hookOf(workflowId: string): Promise<Hook> {
  const res = await journeyFetch(ctx, "/v1/webhooks/inbound");
  const { items } = (await res.json()) as { items: Array<Hook & { workflow_id: string }> };
  const hook = items.find((item) => item.workflow_id === workflowId);
  if (!hook) throw new Error("the trigger created no hook");
  return hook;
}

async function setSecret(id: string, body: unknown, key = ctx.apiKey) {
  const res = await fetch(`${ctx.baseUrl}/v1/webhooks/inbound/${id}/secret`, {
    method: "PUT",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  answers.push(text);
  return { status: res.status, body: JSON.parse(text) as Record<string, unknown> };
}

async function deliverGitHub(slug: string, secret: string, event = "push") {
  const body = JSON.stringify({ ref: "refs/heads/main" });
  const res = await fetch(`${ctx.baseUrl}/v1/hooks/${slug}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-delivery": uuid(),
      "x-github-event": event,
      "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
    },
    body,
  });
  answers.push(await res.text());
  return res.status;
}

async function deliverStripe(slug: string, secret: string) {
  const body = JSON.stringify({ id: `evt_${hex(8)}`, type: "charge.failed" });
  // allow-wall-clock: the HTTP ingress verifies the live signature window.
  const ts = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  const res = await fetch(`${ctx.baseUrl}/v1/hooks/${slug}`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": `t=${ts},v1=${v1}` },
    body,
  });
  answers.push(await res.text());
  return res.status;
}

async function mcp(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ text?: string }>)[0]?.text ?? "null";
  answers.push(text);
  return JSON.parse(text) as Record<string, unknown>;
}

async function storedSecret(id: string): Promise<string> {
  const [row] = await ctx.db
    .select({ ciphertext: webhooksInbound.secret_ciphertext, iv: webhooksInbound.secret_iv })
    .from(webhooksInbound)
    .where(eq(webhooksInbound.id, id));
  if (!row) throw new Error("hook missing");
  return `${Buffer.from(row.iv).toString("hex")}:${Buffer.from(row.ciphertext).toString("hex")}`;
}

beforeAll(async () => {
  logs = captureLogLines();
  ctx = await createJourneyCtx("webhook-signing-secret");
  endUserKey = await seedKey(ctx.tenantId, ctx.rbacRoleIds.enduser, "enduser-signing-secret");
  const [tenant] = await ctx.db
    .insert(tenants)
    .values({ slug: "signing-secret-other", display_name: "Other workspace" })
    .returning();
  if (!tenant) throw new Error("seed second tenant failed");
  otherTenantKey = await seedKey(tenant.id, ctx.rbacRoleIds.admin, "admin-other-workspace");
  client = new Client({ name: "signing-secret-journey", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(ctx.mcpUrl), {
      requestInit: { headers: { authorization: `Bearer ${ctx.apiKey}` } },
    }) as unknown as Transport,
  );
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  await client?.close();
  await ctx?.cleanup();
  logs?.stop();
}, JOURNEY_HOOK_TIMEOUT);

describe("a person sets the signing secret of a webhook that a workflow trigger created", () => {
  test("AC-1: HTTP, MCP, the invocation answer and the usage summary show that the secret is missing", async () => {
    const workflowId = await saveWorkflow("secret-missing", "github-hmac");
    const hook = await hookOf(workflowId);
    expect(hook.secret_missing).toBe(true);

    const single = await journeyFetch(ctx, `/v1/webhooks/inbound/${hook.id}`);
    expect(((await single.json()) as Hook).secret_missing).toBe(true);

    const listed = (await mcp("list_inbound_hooks")).hooks as Array<Record<string, unknown>>;
    expect(listed.find((item) => item.id === hook.id)).toMatchObject({
      secret_missing: true,
      secret_setup: expect.stringContaining(`subkit hooks set-secret ${hook.id}`),
    });
    const read = (await mcp("get_inbound_hook", { id: hook.id })).hook as Record<string, unknown>;
    expect(read.secret_missing).toBe(true);
    expect(read.secret_setup).toContain("Cockpit");

    const invocation = await journeyFetch(ctx, `/v1/workflows/${workflowId}/invocation`);
    expect(((await invocation.json()) as { hooks: unknown[] }).hooks).toEqual([
      expect.objectContaining({ id: hook.id, secret_missing: true }),
    ]);

    const usage = await buildWorkflowUsage(ctx.db, ctx.tenantId, {
      id: workflowId,
      slug: "secret-missing",
      name: "secret-missing",
      definition: { steps: [] },
    });
    expect(usage.access.find((entry) => entry.via === "webhook")?.detail).toContain(
      `subkit hooks set-secret ${hook.id}`,
    );
  });

  test("AC-2, AC-3: the new secret verifies GitHub deliveries, the previous one answers 401", async () => {
    const hook = await hookOf(await saveWorkflow("secret-github", "github-hmac"));
    expect(await deliverGitHub(hook.slug, FIRST_SECRET)).toBe(401);

    const first = await setSecret(hook.id, { secret: FIRST_SECRET });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ id: hook.id, slug: hook.slug, secret_missing: false });
    expect(await deliverGitHub(hook.slug, FIRST_SECRET)).toBe(202);
    const read = (await mcp("get_inbound_hook", { id: hook.id })).hook as Record<string, unknown>;
    expect(read.secret_missing).toBe(false);
    expect(read).not.toHaveProperty("secret_setup");

    expect((await setSecret(hook.id, { secret: SECOND_SECRET })).status).toBe(200);
    expect(await deliverGitHub(hook.slug, FIRST_SECRET)).toBe(401);
    expect(await deliverGitHub(hook.slug, SECOND_SECRET)).toBe(202);
  });

  test("AC-3: a Stripe-signed delivery is held for approval once the secret is set", async () => {
    const hook = await hookOf(await saveWorkflow("secret-stripe", "stripe-signature"));
    expect(hook).toMatchObject({ verifier: "stripe", secret_missing: true });
    expect(await deliverStripe(hook.slug, FIRST_SECRET)).toBe(401);
    expect((await setSecret(hook.id, { secret: FIRST_SECRET })).status).toBe(200);
    expect(await deliverStripe(hook.slug, FIRST_SECRET)).toBe(202);
  });

  test("AC-5: a new version with other events keeps the address and the secret", async () => {
    const workflowId = await saveWorkflow("secret-kept", "github-hmac", ["push"]);
    const hook = await hookOf(workflowId);
    await setSecret(hook.id, { secret: FIRST_SECRET });
    const saved = await journeyFetch(ctx, `/v1/workflows/${workflowId}`, {
      method: "PUT",
      body: JSON.stringify(
        definition("secret-kept", "github-hmac", ["push", "release"], "return { changed: true };"),
      ),
    });
    expect(saved.status).toBe(200);
    expect(await hookOf(workflowId)).toMatchObject({
      id: hook.id,
      slug: hook.slug,
      secret_missing: false,
    });
    expect(await deliverGitHub(hook.slug, FIRST_SECRET, "release")).toBe(202);
  });

  test("AC-6: without inbound_hook:write 403, from another workspace 404, and the secret stays", async () => {
    const hook = await hookOf(await saveWorkflow("secret-guarded", "github-hmac"));
    await setSecret(hook.id, { secret: FIRST_SECRET });
    const before = await storedSecret(hook.id);
    expect((await setSecret(hook.id, { secret: OTHER_SECRET }, endUserKey)).status).toBe(403);
    expect((await setSecret(hook.id, { secret: OTHER_SECRET }, otherTenantKey)).status).toBe(404);
    expect((await setSecret(uuid(), { secret: OTHER_SECRET })).status).toBe(404);
    expect(await storedSecret(hook.id)).toBe(before);
    expect(await deliverGitHub(hook.slug, FIRST_SECRET)).toBe(202);
  });

  test("AC-7: an empty secret is refused by name and changes nothing", async () => {
    const hook = await hookOf(await saveWorkflow("secret-empty", "github-hmac"));
    const before = await storedSecret(hook.id);
    for (const secret of ["", "  \n"]) {
      const refused = await setSecret(hook.id, { secret });
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({
        code: "bad_request",
        message: "the signing secret must not be empty",
      });
    }
    expect((await setSecret(hook.id, {})).status).toBe(400);
    expect((await setSecret(hook.id, { secret: 7 })).status).toBe(400);
    expect(await storedSecret(hook.id)).toBe(before);
    expect((await hookOf((await workflowOf(hook.id)) ?? "")).secret_missing).toBe(true);
  });

  test("a trigger without signature check never reports a missing secret, until it asks for one", async () => {
    const workflowId = await saveWorkflow("secret-unsigned", "none");
    expect((await hookOf(workflowId)).secret_missing).toBe(false);
    const saved = await journeyFetch(ctx, `/v1/workflows/${workflowId}`, {
      method: "PUT",
      body: JSON.stringify(definition("secret-unsigned", "github-hmac", [])),
    });
    expect(saved.status).toBe(200);
    expect((await hookOf(workflowId)).secret_missing).toBe(true);
  });

  test("two people at the same time: one secret wins and the audit names both changes", async () => {
    const hook = await hookOf(await saveWorkflow("secret-race", "github-hmac"));
    const secondAdmin = await seedKey(ctx.tenantId, ctx.rbacRoleIds.admin, "second-admin");
    const results = await Promise.all([
      setSecret(hook.id, { secret: FIRST_SECRET }),
      setSecret(hook.id, { secret: SECOND_SECRET }, secondAdmin),
    ]);
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    const statuses = [
      await deliverGitHub(hook.slug, FIRST_SECRET),
      await deliverGitHub(hook.slug, SECOND_SECRET),
    ];
    expect(statuses.toSorted()).toEqual([202, 401]);
    expect(new Set((await secretAudit(hook.id)).map((entry) => entry.actor_id)).size).toBe(2);
  });

  test("AC-4: the audit names the person and the hook, and the secret appears nowhere", async () => {
    const hook = await hookOf(await saveWorkflow("secret-audit", "github-hmac"));
    await setSecret(hook.id, { secret: FIRST_SECRET });
    expect(await secretAudit(hook.id)).toEqual([
      expect.objectContaining({
        actor_type: "user",
        actor_id: ctx.userId,
        resource_type: "webhook_inbound",
        resource_id: hook.id,
        result: "success",
        metadata: expect.objectContaining({ slug: hook.slug }),
      }),
    ]);
    await _drainAuditWritesForTests();
    const everything = [
      ...answers,
      ...logs.lines(),
      JSON.stringify(await ctx.db.select().from(auditLog)),
    ].join("\n");
    expect(everything).toContain("webhook.inbound.secret_set");
    for (const secret of [FIRST_SECRET, SECOND_SECRET, OTHER_SECRET])
      expect(everything).not.toContain(secret);
  });
});

async function workflowOf(hookId: string): Promise<string | undefined> {
  const [row] = await ctx.db
    .select({ workflow_id: webhooksInbound.workflow_id })
    .from(webhooksInbound)
    .where(eq(webhooksInbound.id, hookId));
  return row?.workflow_id;
}

function secretAudit(hookId: string) {
  return ctx.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.resource_id, hookId), eq(auditLog.action, "webhook.inbound.secret_set")))
    .orderBy(asc(auditLog.ts));
}
