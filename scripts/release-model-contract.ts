#!/usr/bin/env bun

import { generateText, jsonSchema, tool } from "ai";
import { GeneratedWorkflowSchema } from "../apps/engine/src/conversations/authoring-pipeline.ts";
import { JudgeVerdictSchema } from "../apps/engine/src/conversations/preview-judge.ts";
import { toInputExamples } from "../apps/engine/src/conversations/tools/sdk-wrap/invoke.ts";
import { AiSdkModel } from "../apps/engine/src/llm/runtime/ai-sdk-model.ts";
import {
  initializeModel,
  withToolInputExamples,
} from "../apps/engine/src/llm/runtime/model-init.ts";
import { zodToJsonSchema7 } from "../apps/engine/src/mcp/json-schema.ts";
import {
  assertLiveInputBound,
  assertLiveToolEvidence,
  LIVE_OUTPUT_TOKEN_LIMITS,
  LIVE_TOOL_EXAMPLE,
} from "./lib/llm-live-checks.ts";

type ProviderAdapter = "anthropic" | "openai";
type CapturedRequest = { provider: ProviderAdapter; body: unknown };

interface ContractResult {
  readonly id: string;
  readonly detail: string;
}

const FIXTURE_BASE_URL = "https://release-contract.invalid/v1";
const FIXTURE_KEY = "fixture-key";
const WORKFLOW_FIXTURE = {
  name: "Count users",
  slug: "count-users",
  required_caller_kind: "user",
  steps: [{ id: "count", kind: "transform", language: "javascript", expression: "return 10;" }],
};
const VERDICT_FIXTURE = {
  verdict: "passes" as const,
  reason: "The final output reports the expected user count.",
  missing: [],
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function responseFor(provider: ProviderAdapter, body: unknown): Response {
  const text = JSON.stringify(body);
  const toolCall = text.includes("record_check");
  if (provider === "anthropic") {
    return json({
      id: "msg_release_contract",
      type: "message",
      role: "assistant",
      model: "claude-fixture",
      content: toolCall
        ? [
            {
              type: "tool_use",
              id: "toolu_release_contract",
              name: "record_check",
              input: { name: "live-gate", ok: true },
            },
          ]
        : [{ type: "text", text: JSON.stringify(WORKFLOW_FIXTURE) }],
      stop_reason: toolCall ? "tool_use" : "end_turn",
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  }
  const structured = text.includes("verdict") ? VERDICT_FIXTURE : WORKFLOW_FIXTURE;
  return json({
    id: "chatcmpl_release_contract",
    object: "chat.completion",
    created: 0,
    model: "gpt-fixture",
    choices: [
      toolCall
        ? {
            index: 0,
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "call_release_contract",
                  type: "function",
                  function: {
                    name: "record_check",
                    arguments: JSON.stringify({ name: "live-gate", ok: true }),
                  },
                },
              ],
            },
            finish_reason: "tool_calls",
          }
        : {
            index: 0,
            message: { role: "assistant", content: JSON.stringify(structured) },
            finish_reason: "stop",
          },
    ],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });
}

async function withFixtureTransport<T>(
  fn: (requests: CapturedRequest[]) => Promise<T>,
): Promise<T> {
  const requests: CapturedRequest[] = [];
  const previousFetch = globalThis.fetch;
  const previousOpenAiBaseUrl = process.env.OPENAI_BASE_URL;
  const previousAnthropicBaseUrl = process.env.ANTHROPIC_BASE_URL;
  process.env.OPENAI_BASE_URL = FIXTURE_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = FIXTURE_BASE_URL;
  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const request = new Request(input, init);
      const provider: ProviderAdapter = request.headers.has("anthropic-version")
        ? "anthropic"
        : "openai";
      const route = provider === "anthropic" ? "messages" : "chat/completions";
      const url = new URL(request.url);
      if (request.method !== "POST" || url.origin + url.pathname !== `${FIXTURE_BASE_URL}/${route}`)
        throw new Error("Unrecognized model fixture request");
      const body = await request.json();
      requests.push({ provider, body });
      return responseFor(provider, body);
    },
    {
      preconnect() {
        throw new Error("Model fixtures have no network transport");
      },
    },
  );
  try {
    return await fn(requests);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousOpenAiBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = previousOpenAiBaseUrl;
    if (previousAnthropicBaseUrl === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = previousAnthropicBaseUrl;
  }
}

async function verifyStructuredOutput(): Promise<void> {
  const model = new AiSdkModel({
    providerOverride: "openai",
    apiKeyOverride: FIXTURE_KEY,
    defaultModel: "gpt-fixture",
    modelOverride: "gpt-fixture",
    maxRetries: 0,
    callTimeoutMs: 5_000,
  });
  const workflowMessages = [{ role: "user" as const, content: "Count users." }];
  assertLiveInputBound(workflowMessages);
  const workflow = await model.generateObject<unknown>({
    messages: workflowMessages,
    schema: zodToJsonSchema7(GeneratedWorkflowSchema),
    maxAttempts: 2,
    maxOutputTokens: LIVE_OUTPUT_TOKEN_LIMITS.generate_workflow,
  });
  if (!workflow.success || !GeneratedWorkflowSchema.safeParse(workflow.response).success)
    throw new Error("workflow fixture did not pass the production schema");
  const verdict = await model.generateObject<unknown>({
    messages: [{ role: "user", content: "The workflow returned 10 users." }],
    schema: zodToJsonSchema7(JudgeVerdictSchema),
    maxAttempts: 2,
    maxOutputTokens: LIVE_OUTPUT_TOKEN_LIMITS.judge_verdict,
  });
  if (!verdict.success || !JudgeVerdictSchema.safeParse(verdict.response).success)
    throw new Error("judge fixture did not pass the production schema");
}

async function verifyToolAdapter(
  provider: ProviderAdapter,
  requests: CapturedRequest[],
): Promise<void> {
  const modelName = provider === "anthropic" ? "claude-fixture" : "gpt-fixture";
  const resolved = await initializeModel({
    providerOverride: provider,
    apiKeyOverride: FIXTURE_KEY,
    defaultModel: modelName,
    modelOverride: modelName,
  });
  if (typeof resolved.model === "string") throw new Error("fixture resolved a gateway model id");
  const model = withToolInputExamples(resolved.model, resolved.provider, resolved.modelId);
  if (typeof model === "string") throw new Error("fixture wrapped a gateway model id");
  const result = await generateText({
    model,
    messages: [{ role: "user", content: 'Call record_check with name "live-gate" and ok true.' }],
    tools: {
      record_check: tool({
        description: "Records a check.",
        inputSchema: jsonSchema<Record<string, unknown>>({
          type: "object",
          properties: { name: { type: "string" }, ok: { type: "boolean" } },
          required: ["name", "ok"],
          additionalProperties: false,
        }),
        ...toInputExamples(LIVE_TOOL_EXAMPLE),
      }),
    },
    toolChoice: "required",
    maxRetries: 0,
    maxOutputTokens: LIVE_OUTPUT_TOKEN_LIMITS.tool_input_examples,
    timeout: { totalMs: 5_000 },
  });
  const request = requests.findLast((entry) => entry.provider === provider);
  if (!request) throw new Error(`${provider} adapter did not issue a fixture request`);
  assertLiveToolEvidence(provider, request.body, result.toolCalls);
}

export async function verifyReleaseModelContract(): Promise<readonly ContractResult[]> {
  return withFixtureTransport(async (requests) => {
    await verifyStructuredOutput();
    await verifyToolAdapter("anthropic", requests);
    await verifyToolAdapter("openai", requests);
    return [
      { id: "workflow.schema", detail: "production workflow schema through the OpenAI adapter" },
      { id: "judge.schema", detail: "production verdict schema through the OpenAI adapter" },
      { id: "tool.examples", detail: "serialized Anthropic and OpenAI input examples" },
    ];
  });
}

async function main(): Promise<number> {
  try {
    const results = await verifyReleaseModelContract();
    for (const result of results) console.log(`PASS ${result.id} ${result.detail}`);
    console.log("verify release-model-contract OK");
    return 0;
  } catch (error) {
    console.error(
      `FAIL release-model-contract ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
}

if (import.meta.main) process.exit(await main());
