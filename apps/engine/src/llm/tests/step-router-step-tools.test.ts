import { describe, expect, it } from "bun:test";
import type { ConversationTool } from "../../conversations/tools/index.ts";
import { prepareStep, type StepRouterParams } from "../runtime/step-router.ts";
import type { LlmProviderKind } from "../types.ts";

function fakeTool(
  name: string,
  category: ConversationTool["category"],
  requiresPersistedWorkflow = false,
): [string, ConversationTool] {
  return [
    name,
    {
      name,
      description: name,
      // biome-ignore lint/suspicious/noExplicitAny: test stub doesn't need a real schema
      inputSchema: {} as any,
      category,
      execute: async () => ({ ok: true, data: {} }),
      ...(requiresPersistedWorkflow ? { requires_persisted_workflow: true as const } : {}),
    },
  ];
}

const TOOLS: Record<string, ConversationTool> = Object.fromEntries([
  fakeTool("ask_user_text", "draft_write"),
  fakeTool("inspect_workflow", "tenant_read"),
  fakeTool("run_workflow", "tenant_write", true),
  fakeTool("export_diagnostic_context", "tenant_write"),
]);

function params(over: Partial<StepRouterParams>): StepRouterParams {
  return {
    stepNumber: 1,
    steps: [],
    messages: [],
    // biome-ignore lint/suspicious/noExplicitAny: not exercised by the router
    model: {} as any,
    tenantDefaultModelId: "claude-sonnet-4-5",
    provider: "anthropic" as LlmProviderKind,
    toolsByName: TOOLS,
    signals: {},
    ...over,
  };
}

describe("prepareStep: continuations stay inside the tools this step can expose (#1059)", () => {
  const paletteToolNames = Object.keys(TOOLS);
  const declared = [
    {
      toolResults: [
        {
          toolName: "export_diagnostic_context",
          output: { ok: true, data: { next_required_tool: "run_workflow" } },
        },
      ],
    },
  ];
  const refused = [
    {
      toolResults: [
        {
          toolName: "run_workflow",
          output: { ok: false, data: { error_code: "x", next_best_actions: ["inspect_workflow"] } },
        },
      ],
    },
  ];

  it("does not require a declared next tool the step cannot expose", () => {
    const decision = prepareStep(params({ steps: declared, paletteToolNames, stepToolNames: [] }));
    expect(decision?.toolChoice).not.toBe("required");
    expect(decision?.system ?? "").not.toContain("run_workflow");
  });

  it("still requires a declared next tool the step can expose", () => {
    const decision = prepareStep(
      params({ steps: declared, paletteToolNames, stepToolNames: paletteToolNames }),
    );
    expect(decision?.toolChoice).toBe("required");
    expect(decision?.activeTools).toContain("run_workflow");
  });

  it("does not force a permitted remedy the step cannot expose", () => {
    const decision = prepareStep(
      params({
        steps: refused,
        paletteToolNames,
        stepToolNames: [],
        signals: { stage: "workflow_persisted" },
      }),
    );
    expect(decision?.reason ?? "").not.toContain("permitted_remedy_continue");
  });

  it("does not resume a permitted remedy the step cannot expose", () => {
    const decision = prepareStep(
      params({
        stepNumber: 0,
        paletteToolNames,
        stepToolNames: [],
        signals: { stage: "workflow_persisted", pendingPermittedRemedy: ["inspect_workflow"] },
      }),
    );
    expect(decision?.reason ?? "").not.toContain("permitted_remedy_continue");
  });
});
