import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { ResolvedPrincipal } from "../../auth/types.ts";
import { getConfig } from "../../config/index.ts";
import { setConfigKey } from "../../config/loader.ts";
import {
  type ConversationTestCtx,
  createConversationTestCtx,
} from "../../conversations/tests/setup.ts";
import { connectors, executions, workflowExecutionAuthorities } from "../../db/schema/index.ts";
import { writeSetupPreferences } from "../../identity/setup-preferences.ts";
import { saveWorkflowDraft } from "../../workflows/drafts.ts";
import { callToolViaDispatcher } from "../adapter.ts";

const BASE_URL = "https://engine.unconfirmed-run.example.test";

let ctx: ConversationTestCtx;
let previousBaseUrl = "";

beforeAll(async () => {
  ctx = await createConversationTestCtx("mcp_run_unconfirmed");
  previousBaseUrl = getConfig().server.public_base_url ?? "";
  await setConfigKey("server.public_base_url", BASE_URL, { force: true });
  await writeSetupPreferences(
    ctx.testDb.db,
    { tenant_id: ctx.tenant_id, user_id: ctx.user_id },
    { ask_before_writing: false },
  );
}, 120_000);

afterAll(async () => {
  await setConfigKey("server.public_base_url", previousBaseUrl, { force: true });
  await ctx?.cleanup();
}, 60_000);

async function unconfirmedWrite(slug: string, requests: string[]) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      return Response.json({ ok: true });
    },
  });
  const [connector] = await ctx.testDb.db
    .insert(connectors)
    .values({
      tenant_id: ctx.tenant_id,
      slug: `${slug}-target`,
      display_name: "Write target",
      driver: "http",
      auth_type: "none",
      environment: "prod",
      base_url: `http://127.0.0.1:${server.port}`,
    })
    .returning();
  if (!connector) throw new Error("connector insert failed");
  const saved = await saveWorkflowDraft(
    {
      tenant_id: ctx.tenant_id,
      actor_id: ctx.user_id,
      request_source: "chat",
      def: {
        name: "Post a note",
        slug,
        steps: [
          {
            id: "post",
            kind: "request",
            method: "POST",
            connector_id: connector.id,
            path: "/notes",
            body: { text: "hello" },
          },
        ],
      },
    },
    ctx.testDb.db,
  );
  if (!saved.draft) throw new Error(saved.errors.join("; "));
  return { workflow_id: saved.draft.workflow_id, version_id: saved.draft.version_id, server };
}

async function runOverMcp(args: Record<string, unknown>) {
  const principal: ResolvedPrincipal = {
    provider: "api_key",
    kind: "user",
    id: ctx.user_id,
    tenant_id: ctx.tenant_id,
    roles: ["admin"],
  };
  const response = await callToolViaDispatcher({
    db: ctx.testDb.db,
    principal,
    mcpMode: "authoring",
    readOnly: false,
    invocation: { surface: "mcp", name: "run_workflow", args },
  });
  const text = (response.content as Array<{ type: string; text: string }>)[0]?.text ?? "{}";
  return { isError: response.isError === true, body: JSON.parse(text) as Record<string, unknown> };
}

describe("bug #1827: MCP run_workflow on a saved, unconfirmed workflow", () => {
  for (const input of [{}, undefined]) {
    test(`asks for the confirmation and writes nothing (${input ? "empty input" : "no input"})`, async () => {
      const slug = `unconfirmed-note-${input ? "empty" : "none"}`;
      const requests: string[] = [];
      const { workflow_id, version_id, server } = await unconfirmedWrite(slug, requests);
      try {
        const result = await runOverMcp({ workflow: slug, ...(input ? { input } : {}) });

        expect(result.isError).toBe(true);
        expect(result.body).toMatchObject({
          error_code: "workflow_activation_required",
          message: expect.stringContaining("needs human review"),
          details: {
            workflow_id,
            draft_version_id: version_id,
            current_version_id: null,
            review_url: expect.stringContaining(`${BASE_URL}/`),
          },
        });
        expect(requests).toEqual([]);
        const runs = await ctx.testDb.db
          .select({ id: executions.id })
          .from(executions)
          .where(
            and(eq(executions.tenant_id, ctx.tenant_id), eq(executions.workflow_id, workflow_id)),
          );
        expect(runs).toEqual([]);
        const authorities = await ctx.testDb.db
          .select({ id: workflowExecutionAuthorities.id })
          .from(workflowExecutionAuthorities)
          .where(eq(workflowExecutionAuthorities.workflow_id, workflow_id));
        expect(authorities).toEqual([]);
      } finally {
        await server.stop(true);
      }
    }, 60_000);
  }
});
