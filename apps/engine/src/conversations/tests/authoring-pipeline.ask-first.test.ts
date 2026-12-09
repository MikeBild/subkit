import { describe, expect, spyOn, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import * as discoveryModule from "../../connectors/discovery/index.ts";
import { runDiscoveryCached } from "../../connectors/discovery/service.ts";
import type { DiscoveredEndpoint, DiscoveryResult } from "../../connectors/discovery/types.ts";
import { connectors, knowledgeChunks, tenants } from "../../db/schema/index.ts";
import { EngineClient } from "../../engine-client/index.ts";
import { createKnowledgeSource } from "../../knowledge/service.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { listLatestShapes } from "../../schema-versions/index.ts";
import { withSelfHostedDriverFetchForTests } from "../../test-helpers/driver-fetch.ts";
import { runAuthoringPipeline } from "../authoring-pipeline.ts";
import { _withConnectorPreflightForTests, preflightConnector } from "../authoring-preflight.ts";
import { createEmptyDraftDocument } from "../authoring-state/index.ts";
import { authorWorkflowTool } from "../tools/author-workflow.ts";
import { dryRunWorkflowTool } from "../tools/dry-run-workflow.ts";
import {
  ctx,
  fetchCalls,
  makeCtx,
  tenant_id,
  tw,
  useAuthoringPipelineSetup,
  VALID_DEF,
} from "./authoring-pipeline-fixtures.ts";

useAuthoringPipelineSetup();

describe("runAuthoringPipeline — ask-first: placeholder destinations are refused, not regenerated", () => {
  const PLACEHOLDER_BODY_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    steps: [
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://api.acme.com/send",
        body: { to: "user@example.com", subject: "Droplets" },
      },
    ],
  };
  const PLACEHOLDER_TRANSFORM_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    steps: [
      {
        id: "compose",
        kind: "transform",
        language: "javascript",
        expression: 'return { to: "recipient@example.com", body: "report" };',
      },
    ],
  };
  const PARAMETERIZED_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { recipient: { type: "string" } },
      required: ["recipient"],
    },
    steps: [
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://api.acme.com/send",
        body: { to: "${input.recipient}", subject: "Droplets" },
      },
    ],
  };
  const PARAMETERIZED_TRANSFORM_DELIVERY_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { recipient: { type: "string" } },
      required: ["recipient"],
    },
    steps: [
      {
        id: "compose",
        kind: "transform",
        language: "javascript",
        expression: "return { to: input.input.recipient, subject: 'Droplets' };",
      },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://api.acme.com/send",
        body: "${steps.compose.data}",
      },
    ],
  };
  const REQUIRED_READ_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { project: { type: "string" } },
      required: ["project"],
    },
    steps: [
      {
        id: "fetch",
        kind: "request",
        method: "GET",
        url: "https://api.acme.com/projects/${input.project}/droplets",
      },
    ],
  };
  const READ_ONLY_RECIPIENT_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { recipient: { type: "string" } },
      required: ["recipient"],
    },
    steps: [
      {
        id: "lookup",
        kind: "request",
        method: "GET",
        url: "https://api.acme.com/reports",
        query: { recipient: "${input.recipient}" },
      },
    ],
  };
  const READ_URL_AND_WRITE_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
    },
    steps: [
      {
        id: "lookup",
        kind: "request",
        method: "GET",
        url: "https://api.acme.com/reports",
        query: { url: "${input.url}" },
      },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "https://api.acme.com/send",
        body: { subject: "Droplets" },
      },
    ],
  };
  const MIXED_READ_WRITE_DESTINATION_DEF = {
    name: "Droplet report",
    slug: "droplet-report",
    input_schema: {
      type: "object",
      properties: { recipient: { type: "string" } },
      required: ["recipient"],
    },
    steps: [
      {
        id: "lookup",
        kind: "request",
        method: "GET",
        url: "${connector.delivery.base_url}/droplets",
        query: { recipient: "${input.recipient}" },
      },
      {
        id: "send",
        kind: "request",
        method: "POST",
        url: "${connector.delivery.base_url}/send",
        body: { to: "${input.recipient}", subject: "Droplets" },
      },
    ],
  };

  for (const [label, def, path] of [
    ["request body.to", PLACEHOLDER_BODY_DEF, "steps.send.body.to"],
    ["JS transform expression", PLACEHOLDER_TRANSFORM_DEF, "steps.compose.expression"],
  ] as const) {
    tw(
      `${label}: ONE pass, authoring_definition_invalid + requires_user_input, field named, nothing stashed, zero egress`,
      async () => {
        let calls = 0;
        getMockProvider().generateOverrides.generate = () => {
          calls += 1;
          return def;
        };
        const toolCtx = makeCtx();
        const result = await runAuthoringPipeline({
          ctx: toolCtx,
          goal: "Send me a daily report of my DigitalOcean droplets by email.",
        });
        expect(result.ok).toBe(false);
        if (result.ok) throw new Error("unreachable");
        expect(result.error_code).toBe("authoring_definition_invalid");
        expect(result.requires_user_input).toBe(true);
        expect(result.attempts).toBe(1);
        expect(calls).toBe(1);
        expect(result.placeholder_destinations?.map((v) => v.path)).toEqual([path]);
        expect(result.errors.map((e) => e.path)).toEqual([path]);
        expect(result.message).toContain(`${path}: placeholder destination`);
        expect(result.message).toContain(
          "ask the user for the real value with ask_user_text or ask_user_form",
        );
        expect(toolCtx._draft.value).toBeNull();
        expect(fetchCalls).toBe(0);
      },
    );
  }

  tw(
    "a parameterized destination (a runtime input placeholder) is the correct design and passes",
    async () => {
      getMockProvider().generateOverrides.generate = () => PARAMETERIZED_DEF;
      const toolCtx = makeCtx();
      const result = await runAuthoringPipeline({ ctx: toolCtx, goal: "email the droplet report" });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error("unreachable");
      expect(result.attempts).toBe(1);
      expect(result.validation.ok).toBe(true);
      expect(toolCtx._draft.value?.workflow.slug).toBe("droplet-report");
      expect(fetchCalls).toBe(0);
    },
  );

  tw("a missing input used by a read remains an input-schema failure", async () => {
    getMockProvider().generateOverrides.generate = () => REQUIRED_READ_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "List the droplets for a project supplied later.",
    });
    expect(authored.ok).toBe(true);
    const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
    expect(preview.ok).toBe(false);
    if (preview.ok) throw new Error("unreachable");
    expect((preview.data as { error_code?: string }).error_code).toBe("input_schema_violation");
    expect(fetchCalls).toBe(0);
  });

  tw(
    "a destination also used by a read remains required and refuses the preview before egress",
    async () => {
      getMockProvider().generateOverrides.generate = () => MIXED_READ_WRITE_DESTINATION_DEF;
      const toolCtx = makeCtx();
      const authored = await authorWorkflowTool.execute(toolCtx, {
        goal: "Look up the droplet report for a recipient supplied later, then email it.",
        input_example: { recipient: "recipient@example.test" },
      });
      expect(authored.ok).toBe(true);
      expect(
        ((toolCtx._draft.value?.workflow.input_schema ?? {}) as { required?: unknown }).required,
      ).toEqual(["recipient"]);
      const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
      expect(preview.ok).toBe(false);
      if (preview.ok) throw new Error("unreachable");
      expect((preview.data as { error_code?: string }).error_code).toBe("input_schema_violation");
      expect(fetchCalls).toBe(0);
    },
  );

  tw("a destination used by a live transform remains required", async () => {
    getMockProvider().generateOverrides.generate = () => ({
      ...PARAMETERIZED_DEF,
      steps: [
        {
          id: "format",
          kind: "transform",
          language: "javascript",
          expression: "return input.input.recipient;",
        },
        PARAMETERIZED_DEF.steps[0],
      ],
    });
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Email the droplet report to a recipient supplied later.",
      input_example: { recipient: "recipient@example.test" },
    });
    expect(authored.ok).toBe(true);
    const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
    expect(preview.ok).toBe(false);
    if (preview.ok) throw new Error("unreachable");
    expect((preview.data as { error_code?: string }).error_code).toBe("input_schema_violation");
    expect(fetchCalls).toBe(0);
  });

  for (const [field, expression] of [
    ["output_transform", '{ "recipient": $input.recipient }'],
    ["validation_expression", "$input.recipient = 'recipient@example.test'"],
  ] as const) {
    tw(`a destination used by ${field} remains required`, async () => {
      getMockProvider().generateOverrides.generate = () => ({
        ...PARAMETERIZED_DEF,
        [field]: expression,
      });
      const toolCtx = makeCtx();
      const authored = await authorWorkflowTool.execute(toolCtx, {
        goal: "Email the droplet report to a recipient supplied later.",
        input_example: { recipient: "recipient@example.test" },
      });
      expect(authored.ok).toBe(true);
      const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
      expect(preview.ok).toBe(false);
      if (preview.ok) throw new Error("unreachable");
      expect((preview.data as { error_code?: string }).error_code).toBe("input_schema_violation");
      expect(fetchCalls).toBe(0);
    });
  }

  tw(
    "an inferred placeholder sample is omitted so the held preview reports the missing recipient",
    async () => {
      getMockProvider().generateOverrides.generate = () => PARAMETERIZED_DEF;
      const toolCtx = makeCtx();
      const authored = await authorWorkflowTool.execute(toolCtx, {
        goal: "Email the droplet report to a recipient supplied later.",
        input_example: { recipient: "weather-recipient@example.invalid" },
      });
      expect(authored.ok).toBe(true);
      expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({});
      const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
      expect(preview.ok).toBe(true);
      const data = preview.data as {
        missing_destinations?: Array<{ step_id: string; input: string }>;
        preview_evidence?: { held_steps?: string[] };
      };
      expect(data.missing_destinations).toEqual([{ step_id: "send", input: "recipient" }]);
      expect(data.preview_evidence?.held_steps).toEqual(["send"]);
    },
  );

  tw(
    "an inferred destination sample flowing through a transform is omitted before dry run",
    async () => {
      getMockProvider().generateOverrides.generate = () => PARAMETERIZED_TRANSFORM_DELIVERY_DEF;
      const toolCtx = makeCtx();
      const authored = await authorWorkflowTool.execute(toolCtx, {
        goal: "Email the droplet report to a recipient supplied later.",
        input_example: { recipient: "weather-recipient@example.invalid" },
      });
      expect(authored.ok).toBe(true);
      expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({});
      const preview = await dryRunWorkflowTool.execute(toolCtx, { input: {} });
      expect((preview.data as { error_code?: string }).error_code).not.toBe(
        "workflow_placeholder_destination",
      );
    },
  );

  tw("a destination sample quoted by the user survives a transform-backed write", async () => {
    getMockProvider().generateOverrides.generate = () => PARAMETERIZED_TRANSFORM_DELIVERY_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Email the droplet report to weather-recipient@example.invalid.",
      input_example: { recipient: "weather-recipient@example.invalid", report_kind: "daily" },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      recipient: "weather-recipient@example.invalid",
      report_kind: "daily",
    });
  });

  tw("a read-only workflow keeps its destination-shaped model sample", async () => {
    getMockProvider().generateOverrides.generate = () => READ_ONLY_RECIPIENT_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Look up a report for a recipient supplied later.",
      input_example: { recipient: "weather-recipient@example.invalid" },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      recipient: "weather-recipient@example.invalid",
    });
  });

  tw("a read URL sample remains when an independent step writes", async () => {
    getMockProvider().generateOverrides.generate = () => READ_URL_AND_WRITE_DEF;
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Look up a report URL supplied later, then send a report.",
      input_example: { url: "https://example.invalid/report" },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      url: "https://example.invalid/report",
    });
  });

  tw("a placeholder in a message field of the same write is preserved", async () => {
    getMockProvider().generateOverrides.generate = () => ({
      ...PARAMETERIZED_DEF,
      input_schema: {
        type: "object",
        properties: { recipient: { type: "string" }, message: { type: "string" } },
      },
      steps: [
        {
          ...PARAMETERIZED_DEF.steps[0],
          body: {
            to: "${input.recipient}",
            message: "${input.message}",
            subject: "Droplets",
          },
        },
      ],
    });
    const toolCtx = makeCtx();
    const authored = await authorWorkflowTool.execute(toolCtx, {
      goal: "Email the droplet report to a recipient supplied later.",
      input_example: {
        recipient: "weather-recipient@example.invalid",
        message: "The sample mentions user@example.com but is not a destination.",
      },
    });
    expect(authored.ok).toBe(true);
    expect(toolCtx._draft.value?.workflow.input_schema_sample).toEqual({
      message: "The sample mentions user@example.com but is not a destination.",
    });
  });

  tw("a placeholder explicitly named in the user goal is refused before generation", async () => {
    getMockProvider().generateOverrides.generate = () => PLACEHOLDER_BODY_DEF;
    const toolCtx = makeCtx();
    const result = await authorWorkflowTool.execute(toolCtx, {
      goal: "Email the droplet report to user@example.com.",
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect((result.data as { error_code?: string }).error_code).toBe(
      "authoring_definition_invalid",
    );
    expect(toolCtx._draft.value).toBeNull();
    expect(fetchCalls).toBe(0);
  });

  tw(
    "author_workflow envelope: requires_user_input, ask-first next_best_actions, placeholder_destinations, previous draft kept",
    async () => {
      getMockProvider().generateOverrides.generate = () => PLACEHOLDER_BODY_DEF;
      const toolCtx = makeCtx();
      const before = createEmptyDraftDocument();
      before.workflow = {
        name: "Kept",
        slug: "kept",
        steps: [{ id: "a", kind: "transform", language: "javascript", expression: "return 1;" }],
      };
      toolCtx._draft.value = before;
      const result = await authorWorkflowTool.execute(toolCtx, {
        goal: "Send me a daily report of my DigitalOcean droplets by email.",
      });
      expect(result.ok).toBe(false);
      const data = result.data as {
        error_code: string;
        requires_user_input: boolean;
        next_best_actions: string[];
        placeholder_destinations: Array<{ path: string; match: string }>;
        attempts: number;
      };
      expect(data.error_code).toBe("authoring_definition_invalid");
      expect(data.requires_user_input).toBe(true);
      expect(data.next_best_actions).toEqual(["ask_user_text", "ask_user_form", "author_workflow"]);
      expect(data.placeholder_destinations).toEqual([
        expect.objectContaining({ path: "steps.send.body.to", match: "user@example.com" }),
      ]);
      expect(data.attempts).toBe(1);
      expect(toolCtx._draft.value?.workflow.slug).toBe("kept");
      expect(fetchCalls).toBe(0);
    },
  );
});

describe("runAuthoringPipeline — goal-grounded retrieval", () => {
  tw("the generation call retrieves domain knowledge that matches the goal words", async () => {
    const [scoped] = await ctx.db
      .insert(tenants)
      .values({ slug: "t-author-pipeline-retrieval", display_name: "T" })
      .returning();
    const scopedTenant = scoped!.id;
    const source = await createKnowledgeSource(
      {
        tenant_id: scopedTenant,
        input: { name: "Dunning Rules", scope: "global", tags: ["domain:invoicing"] },
        upload: {
          buffer: Buffer.from(
            "# Dunning Rules\n\nEscalate to the second letter after thirty days.\nNever contact customers on public holidays.",
          ),
          filename: "dunning.md",
          mime: "text/markdown",
        },
        actor: null,
      },
      ctx.db,
    );
    getMockProvider().generateOverrides.generate = () => VALID_DEF;
    const toolCtx = {
      ...makeCtx(),
      tenant_id: scopedTenant,
      engineClient: new EngineClient({ tenant_id: scopedTenant, actor_id: null, db: ctx.db }),
    };
    const result = await runAuthoringPipeline({
      ctx: toolCtx,
      goal: "Send overdue invoice reminders every Monday",
    });
    expect(result.ok).toBe(true);

    const generateCall = getMockProvider().calls.find((c) => c.flow === "generate");
    expect(generateCall).toBeDefined();
    const chunkRows = await ctx.db
      .select({ id: knowledgeChunks.id })
      .from(knowledgeChunks)
      .where(
        and(
          eq(knowledgeChunks.tenant_id, scopedTenant),
          eq(knowledgeChunks.knowledge_source_id, source.id),
        ),
      );
    expect(chunkRows.length).toBeGreaterThan(0);
    const included = new Set(generateCall!.included_knowledge_chunk_ids);
    expect(chunkRows.some((r) => included.has(r.id))).toBe(true);
  });

  tw("a connector category narrows knowledge retrieval to its domain tag", async () => {
    const [scoped] = await ctx.db
      .insert(tenants)
      .values({ slug: "t-author-pipeline-domains", display_name: "T" })
      .returning();
    const scopedTenant = scoped!.id;
    const ingest = (name: string, tag: string) =>
      createKnowledgeSource(
        {
          tenant_id: scopedTenant,
          input: { name, scope: "global", tags: [tag] },
          upload: {
            buffer: Buffer.from(`# ${name}\n\nOverdue invoice reminders go out every Monday.`),
            filename: `${tag.replace(":", "-")}.md`,
            mime: "text/markdown",
          },
          actor: null,
        },
        ctx.db,
      );
    const billing = await ingest("Billing reminders", "domain:billing");
    const support = await ingest("Support reminders", "domain:support");
    await ctx.db.insert(connectors).values({
      tenant_id: scopedTenant,
      slug: "domain-billing-api",
      display_name: "Billing API",
      driver: "http",
      base_url: "https://billing.domains.test",
      auth_type: "none",
      category: "billing",
    });
    getMockProvider().generateOverrides.generate = () => VALID_DEF;
    const toolCtx = {
      ...makeCtx(),
      tenant_id: scopedTenant,
      engineClient: new EngineClient({ tenant_id: scopedTenant, actor_id: null, db: ctx.db }),
    };
    const result = await runAuthoringPipeline({
      ctx: toolCtx,
      goal: "Send overdue invoice reminders every Monday",
      connector_ids: ["domain-billing-api"],
    });
    expect(result.ok).toBe(true);
    const generateCall = getMockProvider().calls.find((c) => c.flow === "generate");
    if (!generateCall) throw new Error("generate call missing");
    const chunksOf = async (knowledge_source_id: string) =>
      (
        await ctx.db
          .select({ id: knowledgeChunks.id })
          .from(knowledgeChunks)
          .where(
            and(
              eq(knowledgeChunks.tenant_id, scopedTenant),
              eq(knowledgeChunks.knowledge_source_id, knowledge_source_id),
            ),
          )
      ).map((r) => r.id);
    const included = new Set(generateCall.included_knowledge_chunk_ids);
    expect((await chunksOf(billing.id)).some((id) => included.has(id))).toBe(true);
    expect((await chunksOf(support.id)).some((id) => included.has(id))).toBe(false);
  });
});

describe("runAuthoringPipeline — real pre-flight", () => {
  function route(method: "GET" | "POST", path: string, summary: string): DiscoveredEndpoint {
    return {
      method,
      path,
      summary,
      description: null,
      operation_id: null,
      scopes: [],
      params: [],
      request_body_schema: null,
      request_content_type: null,
      response_schemas: {},
      pagination_hint: null,
      deprecated: false,
    };
  }

  async function seedIndex(base_url: string): Promise<void> {
    const index: DiscoveryResult = {
      source_url: base_url,
      fetched_at: "2026-01-01T00:00:00.000Z",
      strategy: "openapi-direct",
      spec_version: "openapi-3",
      title: "Gadgets",
      servers: [base_url],
      auth_schemes: [],
      endpoints: [
        route("GET", "/v1/gadgets", "List gadgets"),
        route("POST", "/v1/gadgets", "Create gadgets"),
      ],
      warnings: [],
    };
    const spy = spyOn(discoveryModule, "discoverConnectorEndpoints").mockResolvedValue(index);
    try {
      await runDiscoveryCached({ db: ctx.db, tenant_id, actor_id: null }, { base_url });
    } finally {
      spy.mockRestore();
    }
  }

  function recordingFetch(requests: Array<{ method: string; url: string }>): typeof fetch {
    return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = input instanceof Request ? input.url : String(input);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      requests.push({ method: method.toUpperCase(), url });
      return new Response(JSON.stringify({ gadgets: [{ id: "g-1", label: "first" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
  }

  test("an open connector gets one read-only GET probe whose shape reaches the prompt", async () => {
    const base_url = "https://gadgets-open.preflight.test";
    const [connector] = await ctx.db
      .insert(connectors)
      .values({
        tenant_id,
        slug: "gadgets-open",
        display_name: "Gadgets",
        driver: "http",
        base_url,
        auth_type: "none",
      })
      .returning();
    await seedIndex(base_url);
    const requests: Array<{ method: string; url: string }> = [];
    getMockProvider().generateOverrides.generate = () => VALID_DEF;
    const result = await withSelfHostedDriverFetchForTests(recordingFetch(requests), () =>
      _withConnectorPreflightForTests(preflightConnector, () =>
        runAuthoringPipeline({
          ctx: makeCtx(),
          goal: "Summarise all gadgets",
          connector_ids: ["gadgets-open"],
        }),
      ),
    );
    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toContain("/v1/gadgets");
    const shapes = await listLatestShapes(
      { tenant_id, connector_id: connector!.id, max_endpoints: 10 },
      ctx.db,
    );
    expect(shapes.map((s) => s.endpoint_key)).toContain("GET /v1/gadgets");
    const prompt = getMockProvider().calls.find((c) => c.flow === "generate")?.last_user ?? "";
    expect(prompt).toContain("GET /v1/gadgets");
  });

  test("a connector without a saved credential is never probed and never asks", async () => {
    const base_url = "https://gadgets-locked.preflight.test";
    await ctx.db.insert(connectors).values({
      tenant_id,
      slug: "gadgets-locked",
      display_name: "Locked gadgets",
      driver: "http",
      base_url,
      auth_type: "bearer",
    });
    await seedIndex(base_url);
    const requests: Array<{ method: string; url: string }> = [];
    getMockProvider().generateOverrides.generate = () => VALID_DEF;
    const result = await withSelfHostedDriverFetchForTests(recordingFetch(requests), () =>
      _withConnectorPreflightForTests(preflightConnector, () =>
        runAuthoringPipeline({
          ctx: makeCtx(),
          goal: "Summarise all gadgets",
          connector_ids: ["gadgets-locked"],
        }),
      ),
    );
    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(0);
    expect("requires_user_input" in result).toBe(false);
  });
});
