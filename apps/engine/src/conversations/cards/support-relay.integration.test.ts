import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, sql } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import {
  chatCards,
  connectors,
  conversationMessages,
  workflowExecutionAuthorities,
} from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { databaseNow } from "../../test-helpers/database-clock.ts";
import { withSelfHostedDriverFetchForTests } from "../../test-helpers/driver-fetch.ts";
import {
  createJourneyCtx,
  JOURNEY_HOOK_TIMEOUT,
  type JourneyCtx,
  journeyFetch,
  seedWorkflow,
} from "../../tests/journeys/setup.ts";
import { previewWorkflowAuthority } from "../../workflows/execution-authorities.ts";
import { elicitationInput } from "./persistence/support-rows.ts";
import { sendSupportCard } from "./support.ts";
import { pollSupportReplies, SUPPORT_POLL_INTERVAL_MS } from "./support-poll.ts";
import { SupportRelayError, supportRelayReadiness } from "./support-relay.ts";

let ctx: JourneyCtx;
let principal: ResolvedPrincipal;

const CENTRAL = "https://support.central.test";

interface Central {
  status: string;
  answer: string | null;
  failReports: boolean;
  reports: Array<Record<string, unknown>>;
  uploads: Array<{ artifact: string; bytes: number }>;
  reads: string[];
}

const central: Central = {
  status: "received",
  answer: null,
  failReports: false,
  reports: [],
  uploads: [],
  reads: [],
};

const centralFetch: typeof fetch = Object.assign(
  async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const json = (body: unknown, status = 200) => Response.json(body, { status });
    if (request.method === "POST" && url.pathname === "/v1/reports") {
      if (central.failReports) return json({ error: "unavailable" }, 503);
      central.reports.push((await request.json()) as Record<string, unknown>);
      return json({ id: "7d6f8c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f", number: 42 });
    }
    if (request.method === "PUT" && url.pathname.endsWith("/diagnostics/parts")) {
      const form = await request.formData();
      const data = form.get("data");
      central.uploads.push({
        artifact: String(form.get("artifact")),
        bytes: data instanceof Blob ? data.size : 0,
      });
      return json({ stored: true });
    }
    if (request.method === "GET" && url.pathname === "/v1/reports/42") {
      central.reads.push(url.searchParams.get("reporter") ?? "");
      return json({
        id: "7d6f8c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f",
        number: 42,
        status: central.status,
        public_note: central.answer,
      });
    }
    return json({ error: "not_found" }, 404);
  },
  { preconnect: () => {} },
);

async function approveSending(workflow: { id: string; version_id: string }): Promise<void> {
  const scope = {
    tenant_id: ctx.tenantId,
    workflow_id: workflow.id,
    workflow_version_id: workflow.version_id,
    execution_environment: "prod" as const,
  };
  const preview = await previewWorkflowAuthority(scope, ctx.db);
  const now = await databaseNow(ctx.db);
  await ctx.db.insert(workflowExecutionAuthorities).values({
    ...scope,
    effect_manifest_digest: preview.digest,
    effect_manifest: { ...preview.manifest },
    target_constraints: {
      targets: preview.manifest.effects.flatMap((effect) => (effect.target ? [effect.target] : [])),
    },
    valid_from: new Date(now.getTime() - 60_000),
    valid_until: new Date(now.getTime() + 3_600_000),
    max_runs: 100,
    created_by: ctx.userId,
  });
}

async function installSupportWorkflows(): Promise<void> {
  const [connector] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenantId,
      slug: "subkit-support",
      display_name: "SubKit Support",
      driver: "http",
      environment: "prod",
      auth_type: "none",
      base_url: CENTRAL,
      config: {},
    })
    .returning({ id: connectors.id });
  if (!connector) throw new Error("support connector fixture failed");
  const sendWorkflow = await seedWorkflow(ctx, {
    slug: "subkit-support-send",
    name: "Support-Anfrage senden",
    steps: [
      {
        kind: "request",
        id: "report",
        connector_id: connector.id,
        method: "POST",
        path: "/v1/reports",
        boundary: {
          variables: { "input.idempotency_key": { class: "identifier" } },
          max_body_bytes: 50_000,
          max_calls: 5,
        },
        headers: { "Idempotency-Key": "${input.idempotency_key}" },
        body: {
          title: "${input.title}",
          description: "${input.description}",
          reporter: "${caller.principalId}",
        },
      },
      {
        kind: "transform",
        id: "missing",
        language: "javascript",
        expression: "return input.input.parts;",
      },
      {
        kind: "request",
        id: "upload",
        connector_id: connector.id,
        for_each: "(scope) => scope.missing.data",
        method: "PUT",
        path: "/v1/reports/${scope.report.data.id}/diagnostics/parts",
        boundary: {
          variables: { "scope.report.data.id": { class: "uuid" } },
          max_body_bytes: 360_000,
          max_calls: 2560,
        },
        multipart: [
          { name: "artifact", value: "${item.artifact}" },
          {
            name: "data",
            file: "${item.data}",
            filename: "diagnostic-part.bin",
            content_type: "application/octet-stream",
          },
        ],
      },
      {
        kind: "transform",
        id: "receipt",
        language: "javascript",
        expression:
          "return { id: input.scope.report.data.id, number: input.scope.report.data.number, url: 'https://support.central.test/r/42' };",
      },
    ],
  });
  await approveSending(sendWorkflow);
  await seedWorkflow(ctx, {
    slug: "subkit-support-read",
    name: "Support-Anfrage ansehen",
    steps: [
      {
        kind: "request",
        id: "report",
        connector_id: connector.id,
        method: "GET",
        path: "/v1/reports/${input.number}",
        boundary: {
          variables: {
            "input.number": { class: "identifier" },
            "caller.principalId": { caller_bound: true },
          },
          max_body_bytes: 0,
          max_calls: 5,
        },
        query: { reporter: "${caller.principalId}" },
      },
      {
        kind: "transform",
        id: "answer",
        language: "javascript",
        expression:
          "const report = input.scope.report.data; return { number: report.number, status: report.status, answer: report.public_note || null };",
      },
    ],
  });
}

async function supportCard(problem: string): Promise<{ conversation_id: string; card_id: string }> {
  const created = await journeyFetch(ctx, "/v1/conversations", {
    method: "POST",
    body: JSON.stringify({}),
  });
  const conversation_id = ((await created.json()) as { conversation: { id: string } }).conversation
    .id;
  getMockProvider().setConversePlan(conversation_id, [
    { tool: "report_problem", args: { problem, error_code: "connector_timeout" } },
  ]);
  await journeyFetch(ctx, `/v1/conversations/${conversation_id}/messages`, {
    method: "POST",
    body: JSON.stringify({ message: "Please contact support" }),
  });
  const [card] = await ctx.db
    .select({ id: chatCards.id })
    .from(chatCards)
    .where(and(eq(chatCards.conversation_id, conversation_id), eq(chatCards.kind, "support")));
  if (!card) throw new Error("no support card");
  return { conversation_id, card_id: card.id };
}

async function statusCards(conversation_id: string) {
  return ctx.db
    .select({ state: chatCards.state, payload: chatCards.payload })
    .from(chatCards)
    .where(and(eq(chatCards.conversation_id, conversation_id), eq(chatCards.kind, "status")));
}

function send(ref: { conversation_id: string; card_id: string }) {
  return withSelfHostedDriverFetchForTests(centralFetch, () =>
    sendSupportCard(ctx.db, { tenant_id: ctx.tenantId, ...ref, principal }),
  );
}

function poll(at: Date) {
  return withSelfHostedDriverFetchForTests(centralFetch, () => pollSupportReplies(ctx.db, at));
}

beforeAll(async () => {
  ctx = await createJourneyCtx("support-relay");
  principal = {
    provider: "api_key",
    kind: "user",
    id: ctx.userId,
    tenant_id: ctx.tenantId,
    roles: ["admin"],
  };
  await installSupportWorkflows();
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

describe("support requests travel through the installed subkit-support workflows", () => {
  let ref = { conversation_id: "", card_id: "" };
  const start = new Date("2026-12-05T10:00:00.000Z");

  test("the card says before sending that the relay is approved", async () => {
    ref = await supportCard("The run stops");
    const input = (await elicitationInput(ctx.db, ctx.tenantId, ref.card_id)) as {
      relay?: { workflow_id: string; ready: boolean };
    };
    expect(input.relay).toEqual({ workflow_id: expect.any(String), ready: true });
  });

  test("send runs subkit-support-send with the redacted report and records the remote number", async () => {
    const output = await send(ref);
    expect(output).toMatchObject({ sent: true });
    expect(central.reports).toHaveLength(1);
    expect(central.reports[0]).toMatchObject({ title: "The run stops", reporter: ctx.userId });
    expect(String(central.reports[0]?.description)).toContain("error_code: connector_timeout");
    expect(central.uploads).toEqual([{ artifact: "support_report", bytes: expect.any(Number) }]);
    expect(central.uploads[0]?.bytes).toBeGreaterThan(0);
    const [status] = await statusCards(ref.conversation_id);
    expect(status?.state).toBe("open");
    expect(status?.payload).toMatchObject({
      support_status: "sent",
      relay: "subkit-support",
      remote_number: 42,
      remote_url: "https://support.central.test/r/42",
      requester_id: ctx.userId,
    });
  });

  test("polling reads the request as the requester and moves the status card to in progress", async () => {
    central.status = "in_progress";
    expect(await poll(start)).toEqual({ checked: 1, updated: 1, failed: 0 });
    expect(central.reads).toEqual([ctx.userId]);
    const [status] = await statusCards(ref.conversation_id);
    expect(status?.payload.support_status).toBe("in_progress");
    expect(await poll(new Date(start.getTime() + 60_000))).toEqual({
      checked: 0,
      updated: 0,
      failed: 0,
    });
  });

  test("the central answer arrives in the same conversation and closes the status card", async () => {
    central.status = "resolved";
    central.answer = "We fixed the timeout.";
    const later = new Date(start.getTime() + SUPPORT_POLL_INTERVAL_MS + 1_000);
    expect(await poll(later)).toEqual({ checked: 1, updated: 1, failed: 0 });
    const [status] = await statusCards(ref.conversation_id);
    expect(status?.state).toBe("fulfilled");
    expect(status?.payload).toMatchObject({
      support_status: "answered",
      remote_answer: central.answer,
    });
    const messages = await ctx.db
      .select({ content: conversationMessages.content })
      .from(conversationMessages)
      .where(eq(conversationMessages.conversation_id, ref.conversation_id));
    expect(messages.map((m) => m.content)).toContainEqual(
      expect.objectContaining({ text: central.answer, author: "support" }),
    );
    const again = new Date(later.getTime() + SUPPORT_POLL_INTERVAL_MS + 1_000);
    expect((await poll(again)).checked).toBe(0);
  });

  test("a failed relay sends nothing locally visible as sent and can be retried", async () => {
    const failing = await supportCard("The preview does not load");
    central.failReports = true;
    await expect(send(failing)).rejects.toBeInstanceOf(SupportRelayError);
    expect(await statusCards(failing.conversation_id)).toEqual([]);
    central.failReports = false;
    expect(await send(failing)).toMatchObject({ sent: true });
    const [status] = await statusCards(failing.conversation_id);
    expect(status?.payload).toMatchObject({ relay: "subkit-support", remote_number: 42 });
  });

  test("without an approval the relay reports it is not ready, before anyone sends", async () => {
    const before = await supportRelayReadiness(ctx.db, ctx.tenantId);
    expect(before?.ready).toBe(true);
    await ctx.db
      .update(workflowExecutionAuthorities)
      .set({ revoked_at: sql`clock_timestamp()`, revoked_by: ctx.userId })
      .where(
        and(
          eq(workflowExecutionAuthorities.tenant_id, ctx.tenantId),
          eq(workflowExecutionAuthorities.workflow_id, before!.workflow_id),
        ),
      );
    expect(await supportRelayReadiness(ctx.db, ctx.tenantId)).toEqual({
      workflow_id: before!.workflow_id,
      ready: false,
    });
    const unapproved = await supportCard("The export is empty");
    const input = (await elicitationInput(ctx.db, ctx.tenantId, unapproved.card_id)) as {
      relay?: { ready: boolean };
    };
    expect(input.relay?.ready).toBe(false);
  });
});
