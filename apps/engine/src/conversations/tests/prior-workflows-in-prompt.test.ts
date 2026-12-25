import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import {
  executionSteps,
  executions,
  tenants,
  workflows,
  workflowVersions,
} from "../../db/schema/index.ts";
import { createTestDb, type TestDb } from "../../db/tests/setup.ts";
import { resetMockProvider } from "../../llm/mock-provider.ts";
import { assembleEnhancedPrompt } from "../../llm/runtime/context-assembler.ts";
import { testEnv } from "../../test-helpers/determinism/env.ts";
import { createSeededRandom } from "../../test-helpers/determinism/random.ts";
import { createWorkflow } from "../../workflows/service.ts";

const stripeConnectorId = "00000000-0000-4000-8000-000000000010";
const hubspotConnectorId = "00000000-0000-4000-8000-000000000020";

let ctx: TestDb;
const rng = createSeededRandom(0xc0_03_5e_ed);

beforeAll(async () => {
  testEnv.LLM_PROVIDER = "mock";
  resetMockProvider();
  ctx = await createTestDb("prior_workflows_in_prompt");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function newTenant(label: string): Promise<string> {
  const suffix = rng.bytes(4).reduce((acc, b) => acc + b.toString(16).padStart(2, "0"), "");
  const [t] = await ctx.db
    .insert(tenants)
    .values({ slug: `t-${label}-${suffix}`, display_name: label })
    .returning();
  if (!t) throw new Error("seed tenant failed");
  return t.id;
}

async function seedWorkflow(tenant_id: string, def: Record<string, unknown>): Promise<void> {
  const r = await createWorkflow({ tenant_id, def, actor_id: null }, ctx.db);
  if ("errors" in r) throw new Error(`seed failed: ${r.errors.join("; ")}`);
}

describe("Prior workflows · 5th authoring context source", () => {
  test("structured authoring flow surfaces the matching active workflow as a reference case", async () => {
    const tenant_id = await newTenant("hit");

    await seedWorkflow(tenant_id, {
      name: "Stripe webhook → Slack ops",
      slug: "wf-stripe-slack-ops",
      description: "Notify #ops when a Stripe charge succeeds.",
      trigger: {
        kind: "webhook",
        source: "stripe",
        events: ["charge.succeeded"],
        verify: "stripe-signature",
      },
      steps: [
        {
          id: "ingest",
          kind: "request",
          method: "POST",
          url: "https://api.stripe.com/v1/events",
          connector_id: stripeConnectorId,
        },
        {
          id: "post",
          kind: "request",
          method: "POST",
          url: "https://slack.com/api/chat.postMessage",
        },
      ],
    });
    await seedWorkflow(tenant_id, {
      name: "HubSpot contacts sync",
      slug: "wf-hubspot-sync",
      description: "Mirror contacts from HubSpot to the data warehouse.",
      steps: [
        {
          id: "list",
          kind: "request",
          method: "GET",
          url: "https://api.hubspot.com/crm/v3/objects/contacts",
          connector_id: hubspotConnectorId,
        },
      ],
    });

    const prompt = await assembleEnhancedPrompt(
      {
        tenant_id,
        flow: "generate",
        connector_id: stripeConnectorId,
        user_turns: [{ role: "user", content: "send Slack when Stripe charge succeeds" }],
        max_tokens: 180_000,
        model: "claude-sonnet-4-6",
      },
      ctx.db,
    );

    expect(prompt.system).toContain("### Prior workflows [reference, not template]");
    expect(prompt.system).toContain("wf-stripe-slack-ops");
    expect(prompt.system).toContain("[reference, not template]");
    expect(prompt.system).toContain("webhook (stripe)");
    expect(prompt.system).toContain("1. request");

    expect(prompt.included_prior_workflow_slugs[0]).toBe("wf-stripe-slack-ops");

    expect(prompt.token_counts.prior_workflows).toBeGreaterThan(0);
  });

  test("tenant with no similar workflows omits the section cleanly", async () => {
    const tenant_id = await newTenant("miss");

    const prompt = await assembleEnhancedPrompt(
      {
        tenant_id,
        flow: "generate",
        connector_id: stripeConnectorId,
        user_turns: [{ role: "user", content: "send Slack when Stripe charge succeeds" }],
        max_tokens: 180_000,
        model: "claude-sonnet-4-6",
      },
      ctx.db,
    );

    expect(prompt.system).not.toContain("### Prior workflows");
    expect(prompt.included_prior_workflow_slugs).toEqual([]);
    expect(prompt.token_counts.prior_workflows).toBe(0);
  });
});

describe("AC-3: successful connector contract evidence", () => {
  test("authoring cites only the successful current version and exposes shapes without values", async () => {
    const tenant_id = await newTenant("evidence");
    const other = await newTenant("other-evidence");
    for (const [slug, owner, status, held] of [
      ["proven-response", tenant_id, "succeeded", false],
      ["failed-response", tenant_id, "failed", false],
      ["held-response", tenant_id, "succeeded", true],
      ["foreign-response", other, "succeeded", false],
    ] as const) {
      const result = await createWorkflow(
        {
          tenant_id: owner,
          actor_id: null,
          def: {
            name: slug,
            slug,
            steps: [
              {
                id: "ask",
                kind: "request",
                method: "POST",
                connector_id: stripeConnectorId,
                url: "https://api.openai.com/v1/responses",
                body: {
                  model: "private-model-value",
                  input: [{ role: "user", content: "private-prompt-value" }],
                },
                data_selector: "$.output[0].content[0].text",
              },
            ],
          },
        },
        ctx.db,
      );
      if ("errors" in result) throw new Error(result.errors.join("; "));
      const [run] = await ctx.db
        .insert(executions)
        .values({
          tenant_id: owner,
          workflow_id: result.workflow.id,
          workflow_version_id: result.workflow.current_version_id,
          status,
          hold_writes: held,
          request_source: "api",
          execution_mode: "prod",
        })
        .returning();
      await ctx.db.insert(executionSteps).values({
        tenant_id: owner,
        execution_id: run!.id,
        step_key: "ask",
        kind: "request",
        status: "succeeded",
        held,
      });
    }
    const makePrompt = () =>
      assembleEnhancedPrompt(
        {
          tenant_id,
          flow: "generate",
          connector_id: stripeConnectorId,
          user_turns: [{ role: "user", content: "proven response" }],
          max_tokens: 180_000,
          model: "claude-sonnet-4-6",
        },
        ctx.db,
      );
    const prompt = await makePrompt();
    expect(prompt.system).toContain("Successful endpoint evidence");
    const line = prompt.system
      .split("\n")
      .find((line) => line.startsWith("- Successful endpoint evidence"))!;
    const evidence = JSON.parse(line.slice(line.indexOf(": [") + 2));
    expect(evidence[0].body_shape).toEqual({
      model: "string",
      input: [{ role: "string", content: "string" }],
    });
    expect(evidence[0].method).toBe("POST");
    expect(prompt.system).toContain('"response_projection":"$.output[0].content[0].text"');
    expect(prompt.system).toContain('"path":"/v1/responses"');
    expect(prompt.system).not.toContain("private-prompt-value");
    expect(prompt.system).not.toContain("private-model-value");
    expect(prompt.system).not.toContain("foreign-response");
    expect(prompt.system.match(/Successful endpoint evidence/g)).toHaveLength(1);
    const [proven] = await ctx.db
      .select()
      .from(workflows)
      .where(eq(workflows.slug, "proven-response"));
    const [provenRun] = await ctx.db
      .select()
      .from(executions)
      .where(eq(executions.workflow_id, proven!.id));
    await ctx.db
      .update(executionSteps)
      .set({ status: "failed" })
      .where(eq(executionSteps.execution_id, provenRun!.id));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
    await ctx.db
      .update(executionSteps)
      .set({ status: "succeeded", held: true })
      .where(eq(executionSteps.execution_id, provenRun!.id));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
    await ctx.db
      .update(executionSteps)
      .set({ held: false })
      .where(eq(executionSteps.execution_id, provenRun!.id));
    await ctx.db
      .update(executions)
      .set({ source_kind: "draft" })
      .where(eq(executions.id, provenRun!.id));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
    await ctx.db
      .update(executions)
      .set({ source_kind: "saved" })
      .where(eq(executions.id, provenRun!.id));
    expect((await makePrompt()).system).toContain("Successful endpoint evidence");
    await ctx.db
      .update(executions)
      .set({ tenant_id: other })
      .where(eq(executions.id, provenRun!.id));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
    await ctx.db.update(executions).set({ tenant_id }).where(eq(executions.id, provenRun!.id));
    await ctx.db
      .update(executionSteps)
      .set({ tenant_id: other })
      .where(eq(executionSteps.execution_id, provenRun!.id));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
    await ctx.db
      .update(executionSteps)
      .set({ tenant_id })
      .where(eq(executionSteps.execution_id, provenRun!.id));
    const [version] = await ctx.db
      .select()
      .from(workflowVersions)
      .where(eq(workflowVersions.id, proven!.current_version_id!));
    const [replacement] = await ctx.db
      .insert(workflowVersions)
      .values({ tenant_id, workflow_id: proven!.id, version: 2, dag: version!.dag })
      .returning();
    await ctx.db
      .update(workflows)
      .set({ current_version_id: replacement!.id })
      .where(eq(workflows.id, proven!.id));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
    await ctx.db
      .update(workflows)
      .set({ current_version_id: version!.id })
      .where(eq(workflows.id, proven!.id));
    await ctx.db
      .update(workflows)
      .set({ lifecycle: "archived" })
      .where(eq(workflows.slug, "proven-response"));
    expect((await makePrompt()).system).not.toContain("Successful endpoint evidence");
  });
});
