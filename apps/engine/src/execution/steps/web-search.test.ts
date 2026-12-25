import { describe, expect, test } from "bun:test";
import { RunLlmBudget } from "../../llm/index.ts";
import type { WebSearchStep } from "../../workflows/index.ts";
import type { WebSearchProviderRequest } from "../core/web-search.ts";
import type { StepRunContext } from "../types.ts";
import { runWebSearchStep, type WebSearchConnection, type WebSearchDeps } from "./web-search.ts";

const listings = {
  type: "array",
  items: {
    type: "object",
    required: ["title", "url"],
    properties: { title: { type: "string" }, url: { type: "string" } },
  },
};

const OPENAI: WebSearchConnection = { id: "c-openai", name: "OpenAI", kind: "openai" };
const ANTHROPIC: WebSearchConnection = { id: "c-claude", name: "Claude", kind: "anthropic" };

function step(fields: Partial<WebSearchStep> = {}): WebSearchStep {
  return {
    id: "search",
    kind: "web_search",
    query: "used Hymer ${input.model} near Berlin",
    instructions: "Only dealers.",
    connection: "OpenAI",
    output_schema: listings,
    max_results: 2,
    allowed_domains: ["mobile.de"],
    ...fields,
  } as WebSearchStep;
}

function context(budget = new RunLlmBudget(null)): StepRunContext {
  return {
    tenant_id: "t-1",
    execution_id: "e-1",
    workflow_id: "w-1",
    execution_mode: "prod",
    signal: new AbortController().signal,
    llm_budget: budget,
    db: {},
  } as unknown as StepRunContext;
}

function openAiAnswer(text: string) {
  return {
    output: [
      { type: "web_search_call", status: "completed" },
      {
        type: "message",
        content: [
          {
            type: "output_text",
            text,
            annotations: [
              { type: "url_citation", url: "https://mobile.de/a?utm_source=x", title: "A" },
              { type: "url_citation", url: "https://MOBILE.de/a#top", title: "A again" },
            ],
          },
        ],
      },
    ],
    usage: { input_tokens: 300, output_tokens: 40 },
  };
}

interface Recorder {
  deps: WebSearchDeps;
  sent: Array<{ connection: WebSearchConnection; request: WebSearchProviderRequest }>;
  usage: Array<Record<string, unknown>>;
}

function recorder(
  answer: (signal: AbortSignal) => Promise<{ status: number; body: unknown }>,
  options: { connections?: WebSearchConnection[]; spendOk?: boolean } = {},
): Recorder {
  const sent: Recorder["sent"] = [];
  const usage: Recorder["usage"] = [];
  const connections = options.connections ?? [OPENAI, ANTHROPIC];
  return {
    sent,
    usage,
    deps: {
      findConnection: async (ref) =>
        connections.find((c) => c.id === ref || c.name.toLowerCase() === ref.toLowerCase()) ?? null,
      send: async (connection, request, signal) => {
        sent.push({ connection, request });
        return answer(signal);
      },
      tenantBudget: async () =>
        options.spendOk === false
          ? { ok: false, details: { used_usd: 50, limit_usd: 50 } }
          : { ok: true },
      recordUsage: async (entry) => {
        usage.push(entry as unknown as Record<string, unknown>);
      },
    },
  };
}

const scope = { $input: { model: "ML-T 580" } };

describe("web_search step at run time", () => {
  test("searches through the named OpenAI connection and returns data, citations and searches", async () => {
    const budget = new RunLlmBudget(10_000);
    const rec = recorder(async () => ({
      status: 200,
      body: openAiAnswer(
        JSON.stringify([
          { title: "A", url: "https://mobile.de/a" },
          { title: "B", url: "https://mobile.de/b" },
          { title: "C", url: "https://mobile.de/c" },
        ]),
      ),
    }));
    const result = await runWebSearchStep({ ctx: context(budget), step: step(), scope }, rec.deps);
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({
      data: [
        { title: "A", url: "https://mobile.de/a" },
        { title: "B", url: "https://mobile.de/b" },
      ],
      citations: [{ url: "https://mobile.de/a?utm_source=x", title: "A" }],
      searches: 1,
    });
    expect(result.warnings ?? []).toEqual([]);
    expect(rec.sent).toHaveLength(1);
    const request = rec.sent[0]!.request;
    expect(request.path).toBe("/responses");
    expect(request.body.input).toBe("used Hymer ML-T 580 near Berlin");
    expect(request.body.tools).toEqual([
      { type: "web_search", filters: { allowed_domains: ["mobile.de"] } },
    ]);
    expect(budget.total).toBe(340);
    expect(rec.usage).toHaveLength(1);
    expect(rec.usage[0]).toMatchObject({
      tenant_id: "t-1",
      flow: "workflow_step",
      connection_id: "c-openai",
      prompt_tokens: 300,
      completion_tokens: 40,
      result: "success",
      execution_id: "e-1",
    });
  });

  test("uses the Anthropic server web search tool for an Anthropic connection", async () => {
    const rec = recorder(async () => ({
      status: 200,
      body: {
        content: [
          { type: "server_tool_use", name: "web_search", input: {} },
          { type: "text", text: "[]" },
        ],
        usage: { input_tokens: 10, output_tokens: 2, server_tool_use: { web_search_requests: 2 } },
      },
    }));
    const result = await runWebSearchStep(
      { ctx: context(), step: step({ connection: "claude" }), scope },
      rec.deps,
    );
    expect(result.status).toBe("succeeded");
    expect(result.output).toEqual({ data: [], citations: [], searches: 2 });
    expect(rec.sent[0]!.request.path).toBe("/messages");
    expect(rec.sent[0]!.connection.id).toBe("c-claude");
  });

  test("an answer that is not JSON returns the empty value with a warning", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("Sorry, no idea.") }));
    const result = await runWebSearchStep({ ctx: context(), step: step(), scope }, rec.deps);
    expect(result.status).toBe("succeeded");
    expect((result.output as { data: unknown }).data).toEqual([]);
    expect(result.warnings?.[0]).toMatchObject({
      code: "web_search_empty_result",
      identifier: "web_search_output_invalid",
    });
  });

  test("a rate limit returns the empty value with a warning and does not fail the run", async () => {
    const rec = recorder(async () => ({ status: 429, body: { error: { message: "slow down" } } }));
    const result = await runWebSearchStep(
      {
        ctx: context(),
        step: step({ output_schema: { type: ["object", "null"] } }),
        scope,
      },
      rec.deps,
    );
    expect(result.status).toBe("succeeded");
    expect((result.output as { data: unknown }).data).toBeNull();
    expect(result.warnings?.[0]?.identifier).toBe("web_search_rate_limited");
    expect(result.warnings?.[0]?.message).toContain("next scheduled run tries again");
  });

  test("a provider timeout returns the empty value with a warning", async () => {
    const rec = recorder(
      (signal) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const result = await runWebSearchStep(
      { ctx: context(), step: step({ timeout_ms: 20 }), scope },
      rec.deps,
    );
    expect(result.status).toBe("succeeded");
    expect((result.output as { data: unknown }).data).toEqual([]);
    expect(result.warnings?.[0]?.identifier).toBe("web_search_timeout");
  });

  test("a missing connection fails with a message naming the gap and sends nothing", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("[]") }));
    const result = await runWebSearchStep(
      { ctx: context(), step: step({ connection: "Nope" }), scope },
      rec.deps,
    );
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("web_search_connection_missing");
    expect(result.error?.message).toContain('"Nope"');
    expect(rec.sent).toHaveLength(0);
  });

  test("a connection without web search capability fails without a silent fallback", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("[]") }), {
      connections: [{ id: "c-local", name: "Local", kind: "ollama" }],
    });
    const result = await runWebSearchStep(
      { ctx: context(), step: step({ connection: "Local" }), scope },
      rec.deps,
    );
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("web_search_capability_missing");
    expect(rec.sent).toHaveLength(0);
  });

  test("the run token cap is checked before the search is sent", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("[]") }));
    const result = await runWebSearchStep(
      { ctx: context(new RunLlmBudget(100)), step: step(), scope },
      rec.deps,
    );
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("llm_budget_exceeded");
    expect(rec.sent).toHaveLength(0);
  });

  test("the workspace AI budget is checked before the search is sent", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("[]") }), {
      spendOk: false,
    });
    const result = await runWebSearchStep({ ctx: context(), step: step(), scope }, rec.deps);
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("llm_spend_limit_reached");
    expect(rec.sent).toHaveLength(0);
    expect(rec.usage[0]).toMatchObject({ result: "quota_exhausted" });
  });

  test("a provider error other than rate limit or timeout fails the step", async () => {
    const rec = recorder(async () => ({
      status: 401,
      body: { error: { message: "invalid api key" } },
    }));
    const result = await runWebSearchStep({ ctx: context(), step: step(), scope }, rec.deps);
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("web_search_provider_error");
    expect(result.error?.message).toContain("HTTP 401");
  });

  test("credentials in the query are refused before anything is resolved or sent", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("[]") }));
    const result = await runWebSearchStep(
      { ctx: context(), step: step({ query: "find ${cred.github.token}" }), scope },
      rec.deps,
    );
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("web_search_secret_placeholder");
    expect(rec.sent).toHaveLength(0);
  });

  test("an unresolved placeholder fails the step", async () => {
    const rec = recorder(async () => ({ status: 200, body: openAiAnswer("[]") }));
    const result = await runWebSearchStep(
      { ctx: context(), step: step({ query: "find ${input.missing}" }), scope },
      rec.deps,
    );
    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("placeholder_unresolved");
    expect(rec.sent).toHaveLength(0);
  });
});
