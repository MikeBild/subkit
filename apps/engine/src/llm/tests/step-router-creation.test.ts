import { describe, expect, it } from "bun:test";
import type { ConversationTool } from "../../conversations/tools/index.ts";
import { prepareStep, type StepRouterParams } from "../runtime/step-router.ts";
import type { LlmProviderKind } from "../types.ts";

function fakeTool(
  name: string,
  category: ConversationTool["category"],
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
    },
  ];
}

const TOOLS: Record<string, ConversationTool> = Object.fromEntries([
  fakeTool("inspect_workflow", "tenant_read"),
  fakeTool("author_workflow", "draft_write"),
  fakeTool("dry_run_workflow", "draft_write"),
  fakeTool("save_task", "tenant_write"),
  fakeTool("delete_workflow", "tenant_write"),
]);

function baseParams(over: Partial<StepRouterParams> = {}): StepRouterParams {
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

describe("prepareStep: an open creation request continues to its trial", () => {
  it("requires a tool on the first step and names the build and the preview", () => {
    const decision = prepareStep(
      baseParams({ stepNumber: 0, signals: { continueCreationRequest: "workflow" } }),
    );
    expect(decision?.toolChoice).toBe("required");
    expect(decision?.system).toContain("author_workflow");
    expect(decision?.system).toContain("dry_run_workflow");
    expect(decision?.reason).toContain("creation_request_continue");
  });

  it("names the agent trial and save for an agent request", () => {
    const decision = prepareStep(
      baseParams({ stepNumber: 0, signals: { continueCreationRequest: "agent" } }),
    );
    expect(decision?.toolChoice).toBe("required");
    expect(decision?.system).toContain("save_task");
    expect(decision?.system).toContain("ai_connection_status");
  });

  it("leaves later steps to the model", () => {
    const decision = prepareStep(
      baseParams({ stepNumber: 1, signals: { continueCreationRequest: "workflow" } }),
    );
    expect(decision?.toolChoice).toBeUndefined();
    expect(decision?.system).toBeUndefined();
  });
});

describe("prepareStep: an agent request keeps save_task through the workflow stages", () => {
  it("keeps save_task after the preview only for an agent request", () => {
    const stage = { stage: "workflow_previewed" as const };
    const agent = prepareStep(baseParams({ signals: { ...stage, creationRequest: "agent" } }));
    expect(agent?.activeTools).toContain("save_task");
    expect(agent?.activeTools).not.toContain("delete_workflow");
    const workflow = prepareStep(baseParams({ signals: stage }));
    expect(workflow?.activeTools).not.toContain("save_task");
  });
});
