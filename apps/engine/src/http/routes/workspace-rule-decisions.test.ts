import { afterAll, beforeAll, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { and, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/index.ts";
import { createConnector } from "../../connectors/service.ts";
import { upsertCredential } from "../../credentials/service.ts";
import { withTenantScope } from "../../db/index.ts";
import { auditLog, events, externalApprovalPolicies } from "../../db/schema/index.ts";
import { saveExternalPolicy } from "../../identity/index.ts";
import { createDeterministicUuidFactory } from "../../test-helpers/determinism/ids.ts";
import { createHttpTestServer, type HttpTestServer } from "../tests/setup.ts";

const nextUuid = createDeterministicUuidFactory(0x9a7e3);

let ctx: HttpTestServer;
let mock: Server;
let connectorId: string;
let baseUrl: string;

beforeAll(async () => {
  ctx = await createHttpTestServer("rule-decisions");
  mock = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", () => resolve()));
  const addr = mock.address();
  baseUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  const created = await createConnector(
    {
      tenant_id: ctx.tenantId,
      input: {
        name: "Counted API",
        driver: "http",
        environment: "dev",
        base_url: baseUrl,
        auth_type: "bearer",
        config: {},
      },
      actor_id: ctx.userId,
    },
    ctx.db,
  );
  connectorId = created.id;
  await upsertCredential(
    {
      tenant_id: ctx.tenantId,
      connector_id: connectorId,
      environment: "dev",
      mode: "bearer",
      value: { mode: "bearer", token: "TEST-TOKEN-rule-decisions" },
      actor_id: ctx.userId,
    },
    ctx.db,
  );
});

afterAll(async () => {
  await new Promise<void>((resolve) => mock.close(() => resolve()));
  // allow-wall-clock: wall-clock cap on cleanup to avoid Bun's 5s afterAll timeout.
  await Promise.race([ctx.cleanup(), new Promise<void>((r) => setTimeout(r, 4000))]);
}, 10_000);

const headers = () => ({
  authorization: `Bearer ${ctx.apiKey}`,
  "content-type": "application/json",
});

const call = () =>
  fetch(`${ctx.baseUrl}/v1/connectors/${connectorId}/call`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ method: "GET", path: "/v1/items" }),
  });

async function setConnectorMode(revision: number, mode: "ask" | "allow") {
  const rules = [
    { area: "http" as const, connector_id: connectorId, operation: null, mode },
    {
      class: "egress" as const,
      area: "workspace" as const,
      connector_id: null,
      operation: null,
      mode: "allow" as const,
    },
  ];
  await ctx.db
    .insert(externalApprovalPolicies)
    .values({ tenant_id: ctx.tenantId, revision, rules, legacy_before: null })
    .onConflictDoUpdate({
      target: externalApprovalPolicies.tenant_id,
      set: { revision, rules, legacy_before: null },
    });
}

test("AC-3: one held and two let-through calls show 1 and 2 on the deciding row", async () => {
  const ruleId = `http|${connectorId}|*`;
  await setConnectorMode(1, "ask");
  const held = await call();
  expect(held.status).toBe(409);
  expect(await held.json()).toMatchObject({ details: { reason: { rule_id: ruleId } } });

  await setConnectorMode(2, "allow");
  expect((await call()).status).toBe(200);
  expect((await call()).status).toBe(200);

  await ctx.db.insert(auditLog).values([
    {
      id: nextUuid(),
      ts: new Date(Date.now() - 8 * 24 * 60 * 60_000), // allow-wall-clock: outside the 7-day window
      tenant_id: ctx.tenantId,
      actor_type: "system",
      action: AuditAction.WORKSPACE_APPROVAL_RULE_DECIDED,
      resource_type: "connector",
      resource_id: connectorId,
      result: "success",
      metadata: { rule_id: ruleId, outcome: "allowed" },
    },
    {
      id: nextUuid(),
      tenant_id: nextUuid(),
      actor_type: "system",
      action: AuditAction.WORKSPACE_APPROVAL_RULE_DECIDED,
      resource_type: "connector",
      resource_id: connectorId,
      result: "success",
      metadata: { rule_id: ruleId, outcome: "held" },
    },
  ]);

  const read = await fetch(`${ctx.baseUrl}/v1/workspace/approval-rules`, { headers: headers() });
  expect(read.status).toBe(200);
  const view = (await read.json()) as {
    decisions: Record<string, { held: number; allowed: number }>;
  };
  expect(view.decisions[ruleId]).toEqual({ held: 1, allowed: 2 });
  expect(view.decisions["egress|workspace|*|*"]).toEqual({ held: 0, allowed: 2 });

  const recorded = await ctx.db
    .select({ metadata: auditLog.metadata })
    .from(auditLog)
    .where(eq(auditLog.action, AuditAction.WORKSPACE_APPROVAL_RULE_DECIDED));
  expect(recorded.map((row) => row.metadata)).toEqual(
    expect.arrayContaining([
      { rule_id: ruleId, outcome: "held" },
      { rule_id: ruleId, outcome: "allowed" },
    ]),
  );
});

test("AC-6: every saved rule change, Always allow included, tells open Cockpits to refresh the Rules table", async () => {
  const changes = () =>
    ctx.db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.tenant_id, ctx.tenantId), eq(events.type, "approval_rules.changed")));
  const before = (await changes()).length;
  await withTenantScope(ctx.db, ctx.tenantId, (tx) =>
    saveExternalPolicy(tx, ctx.tenantId, {
      revision: 10,
      legacy_before: null,
      adopted: [],
      rules: [
        {
          class: "egress",
          area: "http",
          connector_id: connectorId,
          operation: `GET ${baseUrl}/v1/items`,
          mode: "allow",
        },
      ],
    }),
  );
  expect((await changes()).length).toBe(before + 1);
});

test("AC-7: an open change proposal is returned on the row its change names", async () => {
  const read = async () =>
    (await (
      await fetch(`${ctx.baseUrl}/v1/workspace/approval-rules`, { headers: headers() })
    ).json()) as {
      revision: number;
      rules: unknown[];
      proposals?: Record<string, { approval_id: string; proposed_via: string }[]>;
    };
  const current = await read();
  const ruleId = `egress|http|${connectorId}|*`;
  const proposed = await fetch(`${ctx.baseUrl}/v1/workspace/approval-rules`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify({
      expected_tenant_id: ctx.tenantId,
      revision: current.revision,
      adopt: [],
      rules: [
        ...current.rules,
        { class: "egress", area: "http", connector_id: connectorId, operation: null, mode: "ask" },
      ],
    }),
  });
  expect(proposed.status).toBe(409);
  const { details } = (await proposed.json()) as { details: { approval_id: string } };
  const after = await read();
  expect(after.proposals?.[ruleId]).toEqual([
    expect.objectContaining({ approval_id: details.approval_id, proposed_via: "http" }),
  ]);
  expect(after.proposals?.[`http|${connectorId}|*`]).toBeUndefined();
});
