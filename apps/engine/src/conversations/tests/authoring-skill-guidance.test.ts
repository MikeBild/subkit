import { beforeAll, describe, expect } from "bun:test";
import { eq } from "drizzle-orm";
import {
  connectors,
  conversations,
  conversationToolCalls,
  tenants,
} from "../../db/schema/index.ts";
import { countTokens } from "../../llm/accounting/index.ts";
import { LlmGenerationAborted } from "../../llm/errors.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { applySkillSeeds, loadEmbeddedSkillSeeds } from "../../skills/seed.ts";
import { runAuthoringPipeline } from "../authoring-pipeline.ts";
import {
  ctx,
  fetchCalls,
  makeCtx,
  tenant_id,
  tw,
  useAuthoringPipelineSetup,
} from "./authoring-pipeline-fixtures.ts";

useAuthoringPipelineSetup();

const SYSTEM_PROMPT_CEILING = 50_000;
let gmailConnectorId: string;
let localMailConnectorId: string;

beforeAll(async () => {
  await applySkillSeeds(loadEmbeddedSkillSeeds().skills, tenant_id, ctx.db);
  await ctx.db
    .update(tenants)
    .set({ llm_primary: "issue-900-unrecognised-model" })
    .where(eq(tenants.id, tenant_id));
  const [gmail] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id,
      slug: "gmail-prod",
      display_name: "Gmail PROD",
      driver: "http",
      base_url: "https://gmail.googleapis.com/gmail/v1",
      auth_type: "none",
      template_slug: "google-gmail",
    })
    .returning();
  if (!gmail) throw new Error("gmail connector fixture missing");
  gmailConnectorId = gmail.id;
  const [localMail] = await ctx.db
    .insert(connectors)
    .values({
      tenant_id,
      slug: "eval-local-gmail",
      display_name: "Local evaluation mail fixture",
      driver: "http",
      base_url: "http://demo-api:8080",
      auth_type: "none",
      template_slug: "http",
    })
    .returning();
  if (!localMail) throw new Error("local mail connector fixture missing");
  localMailConnectorId = localMail.id;
});

const readOneMessage = (connectorId = gmailConnectorId) => ({
  name: "Read one Gmail message",
  slug: "read-one-gmail-message",
  input_schema: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" } },
  },
  steps: [
    {
      id: "message",
      kind: "request",
      connector_id: connectorId,
      method: "GET",
      path: "/users/me/messages/{{input.id}}",
    },
    {
      id: "summary",
      kind: "transform",
      language: "javascript",
      expression:
        "const message = input.scope.message.data; return { id: message.id, snippet: message.snippet };",
    },
  ],
});

const generateCalls = () => getMockProvider().calls.filter((call) => call.flow === "generate");

describe("authoring generation guidance with the real seed skills (#900)", () => {
  tw("a one-step read-only Gmail workflow fits the context and saves a draft", async () => {
    getMockProvider().generateOverrides.generate = () => readOneMessage();
    const toolCtx = makeCtx();
    const result = await runAuthoringPipeline({
      ctx: toolCtx,
      goal: "Read one Gmail message by id with GET /users/me/messages/{id} on the Gmail PROD connector and return its id and snippet.",
      connector_ids: ["gmail-prod"],
    });
    expect(result.ok).toBe(true);
    expect(toolCtx.getDraft().workflow).toMatchObject({ slug: "read-one-gmail-message" });
    const [call] = generateCalls();
    const system = call?.system ?? "";
    expect(countTokens(system)).toBeLessThan(SYSTEM_PROMPT_CEILING);
    expect(system).toContain("# Skill index for this generation");
    expect(system).toContain("`gmail-report-automation` — Gmail report automation");
    expect(system).toContain("# Gmail report automation");
    expect(system).toContain("keep its documented unit next to\n   the value");
    expect(system).toContain("`connector-creation-guidance`");
    expect(system).toContain("(load on demand)");
    expect(fetchCalls).toBe(0);
  });

  tw("a one-sentence goal without a connector fits the context", async () => {
    getMockProvider().generateOverrides.generate = () => ({
      name: "Greeting",
      slug: "greeting",
      steps: [
        {
          id: "greet",
          kind: "transform",
          language: "javascript",
          expression: "return { greeting: 'hello' };",
        },
      ],
    });
    const result = await runAuthoringPipeline({
      ctx: makeCtx(),
      goal: "Return a friendly greeting.",
    });
    expect(result.ok).toBe(true);
    const system = generateCalls()[0]?.system ?? "";
    expect(countTokens(system)).toBeLessThan(SYSTEM_PROMPT_CEILING);
    expect(system).not.toContain("# Gmail report automation");
  });

  tw(
    "generation loads a skill it asks for and regenerates with its complete guidance",
    async () => {
      let calls = 0;
      getMockProvider().generateOverrides.generate = () => {
        calls += 1;
        if (calls === 1) {
          throw new LlmGenerationAborted({
            reason: "the self-healing guidance is not included",
            needs: [
              {
                kind: "skill_guidance",
                connector_slug: null,
                method: null,
                path: null,
                question: null,
                skill_slug: "self-healing",
              },
            ],
          });
        }
        return readOneMessage();
      };
      const result = await runAuthoringPipeline({
        ctx: makeCtx(),
        goal: "Read one Gmail message by id and return its id and snippet.",
        connector_ids: ["gmail-prod"],
      });
      expect(result.ok).toBe(true);
      const [first, second] = generateCalls();
      expect(first?.system).not.toContain("# Self-Healing");
      expect(first?.system).toContain(
        "`self-healing` — Self-healing and patch candidates [runtime] (load on demand)",
      );
      expect(second?.system).toContain(
        "`self-healing` — Self-healing and patch candidates [runtime] (included below)",
      );
    },
  );

  tw("generation retries structured mail guidance needs on a local HTTP fixture", async () => {
    let calls = 0;
    getMockProvider().generateOverrides.generate = () => {
      calls += 1;
      if (calls === 1) {
        throw new LlmGenerationAborted({
          reason: "the required mail guidance is load on demand",
          needs: [
            {
              kind: "skill_guidance",
              connector_slug: "eval-local-gmail",
              method: "POST",
              path: "/gmail/v1/users/me/messages/send",
              question: null,
              skill_slug: "gmail-report-automation",
            },
            {
              kind: "skill_guidance",
              connector_slug: "eval-local-gmail",
              method: "POST",
              path: "/gmail/v1/users/me/messages/send",
              question: null,
              skill_slug: "governed-delivery",
            },
          ],
        });
      }
      return readOneMessage(localMailConnectorId);
    };
    const result = await runAuthoringPipeline({
      ctx: makeCtx(),
      goal: "Read one fixture mail message and return its id and snippet.",
      connector_ids: ["eval-local-gmail"],
    });
    expect(result.ok).toBe(true);
    const [first, second] = generateCalls();
    expect(first?.system).not.toContain("# Gmail report automation");
    expect(first?.system).not.toContain("# Governed report delivery");
    expect(second?.system).toContain("# Gmail report automation");
    expect(second?.system).toContain("# Governed report delivery");
    expect(countTokens(second?.system ?? "")).toBeLessThanOrEqual(SYSTEM_PROMPT_CEILING);
  });

  tw("the next matching author call carries only its loaded guidance needs", async () => {
    const toolCtx = makeCtx();
    const currentToolCallId = "00000000-0000-4000-8000-000000000001";
    const goal = "Read one fixture mail message and return its id and snippet.";
    await ctx.db.insert(conversations).values({
      id: toolCtx.conversation_id,
      tenant_id,
      status: "active",
    });
    const at = (second: number) => new Date(Date.UTC(2026, 11, 9, 14, 50, second));
    const needs = [
      { kind: "skill_guidance", skill_slug: "gmail-report-automation" },
      { kind: "skill_guidance", skill_slug: "governed-delivery" },
    ];
    await ctx.db.insert(conversationToolCalls).values([
      {
        tenant_id,
        conversation_id: toolCtx.conversation_id,
        tool: "author_workflow",
        input: { goal, connector_slugs: ["eval-local-gmail"] },
        output: { error_code: "authoring_generation_failed", needs },
        outcome: "error",
        created_at: at(1),
      },
      {
        tenant_id,
        conversation_id: toolCtx.conversation_id,
        tool: "load_skill",
        input: { slug: "gmail-report-automation" },
        output: { slug: "gmail-report-automation" },
        outcome: "ok",
        created_at: at(2),
      },
      {
        tenant_id,
        conversation_id: toolCtx.conversation_id,
        tool: "load_skill",
        input: { slug: "governed-delivery" },
        output: { slug: "governed-delivery" },
        outcome: "ok",
        created_at: at(3),
      },
      {
        tenant_id,
        conversation_id: toolCtx.conversation_id,
        tool: "load_skill",
        input: { slug: "self-healing" },
        output: { slug: "self-healing" },
        outcome: "ok",
        created_at: at(4),
      },
      {
        id: currentToolCallId,
        tenant_id,
        conversation_id: toolCtx.conversation_id,
        tool: "author_workflow",
        input: { goal, connector_ids: ["eval-local-gmail"] },
        output: null,
        outcome: null,
        created_at: at(5),
      },
    ]);
    getMockProvider().generateOverrides.generate = () => readOneMessage(localMailConnectorId);
    const result = await runAuthoringPipeline({
      ctx: { ...toolCtx, tool_call_id: currentToolCallId },
      goal,
      connector_ids: ["eval-local-gmail"],
    });
    expect(result.ok).toBe(true);
    const system = generateCalls()[0]?.system ?? "";
    expect(system).toContain("# Gmail report automation");
    expect(system).toContain("# Governed report delivery");
    expect(system).not.toContain("# Self-Healing");
    expect(countTokens(system)).toBeLessThanOrEqual(SYSTEM_PROMPT_CEILING);

    const differentGoal = await runAuthoringPipeline({
      ctx: toolCtx,
      goal: "List the local fixture mail folders.",
      connector_ids: ["eval-local-gmail"],
    });
    expect(differentGoal.ok).toBe(true);
    const nextSystem = generateCalls()[1]?.system ?? "";
    expect(nextSystem).not.toContain("# Gmail report automation");
    expect(nextSystem).not.toContain("# Governed report delivery");
  });

  tw("ignores malformed historical connector references", async () => {
    const toolCtx = makeCtx();
    const goal = "Read one fixture mail message and return its id and snippet.";
    await ctx.db.insert(conversations).values({
      id: toolCtx.conversation_id,
      tenant_id,
      status: "active",
    });
    await ctx.db.insert(conversationToolCalls).values({
      tenant_id,
      conversation_id: toolCtx.conversation_id,
      tool: "author_workflow",
      input: { goal, connector_ids: "eval-local-gmail" },
      output: {
        error_code: "authoring_generation_failed",
        needs: [{ kind: "skill_guidance", skill_slug: "gmail-report-automation" }],
      },
      outcome: "error",
    });
    getMockProvider().generateOverrides.generate = () => readOneMessage(localMailConnectorId);
    const result = await runAuthoringPipeline({
      ctx: toolCtx,
      goal,
      connector_ids: ["eval-local-gmail"],
    });
    expect(result.ok).toBe(true);
    expect(generateCalls()[0]?.system).not.toContain("# Gmail report automation");
  });
});
