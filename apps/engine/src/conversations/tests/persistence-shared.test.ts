import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { AuditAction } from "../../audit/types.ts";
import { auditLog, connectors, conversations, tenants, vaultItems } from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { EngineClient } from "../../engine-client/index.ts";
import {
  withConnectorInspection,
  withConnectorProbe,
  withConnectorValidation,
} from "../authoring-state/index.ts";
import { validateConnectorDraft } from "../connector-draft.ts";
import { saveConnectorAtomic } from "../persistence/save-connector.ts";
import type { ToolContext } from "../tools/index.ts";
import { saveConnectorDraftTool } from "../tools/save-connector-draft.ts";
import type { DraftDocument } from "../types.ts";

let ctx: TestDb;
let tenant_id: string;

beforeAll(async () => {
  ctx = await createTestDb("persistence_shared");
  const [t] = await ctx.db
    .insert(tenants)
    .values({ slug: "t-ps", display_name: "T-PS" })
    .returning();
  tenant_id = t!.id;
});

afterAll(async () => {
  await ctx.cleanup();
});

function readyDraft(slug: string): DraftDocument {
  const baseDraft: DraftDocument = {
    mode: "connector_authoring",
    connector: {
      name: slug,
      slug,
      driver: "http",
      environment: "dev",
      auth_type: "bearer",
      base_url: "https://api.example.test",
    },
    workflow: { name: "", steps: [] },
  };
  const validated = withConnectorValidation(
    withConnectorInspection(baseDraft),
    {
      ...baseDraft.connector,
      validation: validateConnectorDraft(baseDraft.connector ?? null, []),
    },
    true,
    "Connector draft validated.",
  );
  return withConnectorProbe(
    validated,
    {
      ...validated.connector,
      latest_probe: {
        ok: true,
        method: "GET",
        path: "/health",
        environment: "dev",
        status_code: 200,
        summary: "ok",
      },
    },
    true,
    "ok",
  );
}

async function seedConversation(): Promise<string> {
  const [conv] = await ctx.db
    .insert(conversations)
    .values({ tenant_id, status: "active" })
    .returning();
  return conv!.id;
}

function buildToolCtx(conversation_id: string, draftRef: { current: DraftDocument }): ToolContext {
  return {
    db: ctx.db,
    tenant_id,
    conversation_id,
    actor_id: null,
    connector_id: null,
    workflow_id: null,
    engineClient: new EngineClient({
      tenant_id,
      actor_id: null,
      actor_type: "system",
      db: ctx.db,
    }),
    getDraft: () => draftRef.current,
    setDraft: async (next) => {
      draftRef.current = next;
    },
    abortSignal: new AbortController().signal,
  };
}

describe("persistence/save-connector vs tool wrapper", () => {
  test("both paths produce identical connector + credential rows", async () => {
    const convA = await seedConversation();
    const draftRefA = { current: readyDraft("ps-tool") };
    const resA = await saveConnectorDraftTool.execute(buildToolCtx(convA, draftRefA), {
      credential: { mode: "bearer", token: "shared-secret-token" },
      environment: "dev",
    });
    expect(resA.ok).toBe(true);
    const idA = (resA.data as { connector: { id: string } }).connector.id;

    const convB = await seedConversation();
    const draftRefB = { current: readyDraft("ps-direct") };
    const resB = await saveConnectorAtomic({
      ctx: buildToolCtx(convB, draftRefB),
      environment: "dev",
      credential: { mode: "bearer", token: "shared-secret-token" },
    });
    expect(resB.ok).toBe(true);
    const idB = (resB.data as { connector: { id: string } }).connector.id;

    const [connA] = await ctx.db
      .select()
      .from(connectors)
      .where(and(eq(connectors.tenant_id, tenant_id), eq(connectors.id, idA)));
    const [connB] = await ctx.db
      .select()
      .from(connectors)
      .where(and(eq(connectors.tenant_id, tenant_id), eq(connectors.id, idB)));
    expect(connA?.driver).toBe(connB?.driver);
    expect(connA?.environment).toBe(connB?.environment);
    expect(connA?.auth_type).toBe(connB?.auth_type);
    expect(connA?.base_url).toBe(connB?.base_url);

    const [credA] = await ctx.db
      .select()
      .from(vaultItems)
      .where(and(eq(vaultItems.tenant_id, tenant_id), eq(vaultItems.connector_id, idA)));
    const [credB] = await ctx.db
      .select()
      .from(vaultItems)
      .where(and(eq(vaultItems.tenant_id, tenant_id), eq(vaultItems.connector_id, idB)));
    expect(credA?.mode).toBe("bearer");
    expect(credB?.mode).toBe("bearer");
    expect(credA?.environment).toBe(credB?.environment);
  });
});

describe("connector.created audit", () => {
  async function createdEntries(connector_id: string) {
    return ctx.db
      .select({ reason: auditLog.reason, metadata: auditLog.metadata })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.tenant_id, tenant_id),
          eq(auditLog.action, AuditAction.CONNECTOR_CREATED),
          eq(auditLog.resource_id, connector_id),
        ),
      );
  }

  test("an explicit chat save writes exactly one connector.created entry", async () => {
    const conversation = await seedConversation();
    const draftRef = { current: readyDraft("ps-audit-tool") };
    const res = await saveConnectorDraftTool.execute(buildToolCtx(conversation, draftRef), {
      credential: { mode: "bearer", token: "audit-token" },
      environment: "dev",
    });
    expect(res.ok).toBe(true);
    const id = (res.data as { connector: { id: string } }).connector.id;

    const entries = await createdEntries(id);

    expect(entries).toHaveLength(1);
    expect(entries[0]?.reason).toBe("manual_re_issue");
    expect(entries[0]?.metadata).toMatchObject({ source: "tool_call", slug: "ps-audit-tool" });
  });

  test("an auto-persisted save writes exactly one connector.created entry", async () => {
    const conversation = await seedConversation();
    const draftRef = { current: readyDraft("ps-audit-auto") };
    const res = await saveConnectorAtomic({
      ctx: buildToolCtx(conversation, draftRef),
      environment: "dev",
      credential: { mode: "bearer", token: "audit-token" },
      emitAutoPersistAudit: true,
      commitIntentKind: "save_connector_draft",
    });
    expect(res.ok).toBe(true);
    const id = (res.data as { connector: { id: string } }).connector.id;

    const entries = await createdEntries(id);

    expect(entries).toHaveLength(1);
    expect(entries[0]?.reason).toBe("auto_persist_on_confirmation");
    expect(entries[0]?.metadata).toMatchObject({
      source: "harness_auto_persist",
      commit_intent_kind: "save_connector_draft",
    });
  });
});
