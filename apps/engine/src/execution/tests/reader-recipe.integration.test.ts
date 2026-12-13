import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ServerResponse } from "node:http";
import { eq } from "drizzle-orm";
import { createConnector } from "../../connectors/service.ts";
import { getBuiltinTemplate } from "../../connectors/templates.ts";
import { executionSteps, executions } from "../../db/schema/index.ts";
import { runExecution } from "../engine.ts";
import {
  createEngineCtx,
  createMockServer,
  createWorkflowRow,
  type EngineTestCtx,
  type MockServer,
} from "./setup.ts";

let ctx: EngineTestCtx;
let reader: MockServer;
let connectorId: string;
let holdNext: ((response: ServerResponse) => void) | undefined;
const received: { path: string; format: string | undefined }[] = [];
const markdown = "# Reader result 東京\n\n[Details](https://example.test/café?x=%26)\n";

beforeAll(async () => {
  ctx = await createEngineCtx("reader-recipe");
  reader = await createMockServer((req, res) => {
    received.push({ path: req.url ?? "", format: req.headers["x-respond-with"] as string });
    if (holdNext) {
      const hold = holdNext;
      holdNext = undefined;
      hold(res);
      return;
    }
    res.writeHead(200, { "content-type": "text/markdown; charset=utf-8" });
    res.end(markdown);
  });
  const connector = await createConnector(
    {
      tenant_id: ctx.tenantId,
      actor_id: null,
      input: {
        name: "Synthetic reader",
        driver: "http",
        environment: "dev",
        base_url: reader.baseUrl,
        auth_type: "none",
        config: {},
      },
    },
    ctx.testDb.db,
  );
  connectorId = connector.id;
});

afterAll(async () => {
  await reader?.close();
  await ctx?.cleanup();
});

for (const [slug, input, path] of [
  [
    "url-to-markdown",
    { url: "https://example.test/café/東京?q=a%2Bb%26c" },
    "/https://example.test/caf%C3%A9/%E6%9D%B1%E4%BA%AC?q=a%2Bb%26c",
  ],
  [
    "sec-filing-to-markdown",
    { sec_url: "https://filings.example.test/issuer/quarterly" },
    "/https://filings.example.test/issuer/quarterly",
  ],
] as const) {
  test(`bug #1341: published ${slug} reaches its reader and persists exact Markdown`, async () => {
    const recipe = getBuiltinTemplate("jina-reader")!.recipes.find((entry) => entry.slug === slug)!;
    const definition = JSON.parse(
      JSON.stringify(recipe.workflow).replaceAll(
        recipe.required_connectors[0]!.placeholder,
        connectorId,
      ),
    );
    const { workflow_id } = await createWorkflowRow(ctx, definition);
    received.length = 0;
    const result = await runExecution({
      db: ctx.testDb.db,
      tenant_id: ctx.tenantId,
      source: { kind: "saved", workflow_id },
      input,
    });
    expect(received).toEqual([{ path, format: "markdown" }]);
    expect(result.status).toBe("succeeded");
    expect(result.output).toBe(markdown);
    const [reopened] = await ctx.testDb.db
      .select()
      .from(executionSteps)
      .where(eq(executionSteps.execution_id, result.execution_id));
    expect(reopened?.output_preview).toBe(markdown);
  });
}

test("filing comparison: abort discards the held revision and rerun persists fresh Markdown", async () => {
  const recipe = getBuiltinTemplate("jina-reader")!.recipes.find(
    (entry) => entry.slug === "sec-filing-to-markdown",
  )!;
  const definition = JSON.parse(
    JSON.stringify(recipe.workflow).replaceAll(
      recipe.required_connectors[0]!.placeholder,
      connectorId,
    ),
  );
  const { workflow_id } = await createWorkflowRow(ctx, definition);
  const arrived = Promise.withResolvers<ServerResponse>();
  holdNext = arrived.resolve;
  const controller = new AbortController();
  const input = { sec_url: "https://filings.example.test/issuer/quarterly" };
  const pending = runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input,
    options: { signal: controller.signal },
  });
  const response = await arrived.promise;
  controller.abort();
  const original = await pending;
  response.end("# Stale filing");
  expect(original.status).toBe("aborted");
  const fresh = await runExecution({
    db: ctx.testDb.db,
    tenant_id: ctx.tenantId,
    source: { kind: "saved", workflow_id },
    input,
    options: { parent_execution_id: original.execution_id },
  });
  expect(fresh.status).toBe("succeeded");
  expect(fresh.output).toBe(markdown);
  const [first] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(eq(executions.id, original.execution_id));
  const [second] = await ctx.testDb.db
    .select()
    .from(executions)
    .where(eq(executions.id, fresh.execution_id));
  expect(first?.status).toBe("aborted");
  expect(second?.parent_execution_id).toBe(original.execution_id);
  expect(second?.workflow_version_id).toBe(first?.workflow_version_id);
  const originalSteps = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(eq(executionSteps.execution_id, original.execution_id));
  expect(originalSteps[0]?.output_preview).toBeNull();
  const freshSteps = await ctx.testDb.db
    .select()
    .from(executionSteps)
    .where(eq(executionSteps.execution_id, fresh.execution_id));
  expect(freshSteps[0]?.output_preview).toBe(markdown);
});
