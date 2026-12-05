import { describe, expect, test } from "bun:test";
import type { ConversationTool } from "../../conversations/tools/index.ts";
import { prepareStep, type StepRouterParams } from "../runtime/step-router.ts";
import type { LlmProviderKind } from "../types.ts";

function fakeTool(
  name: string,
  category: ConversationTool["category"],
  authoring_resource?: ConversationTool["authoring_resource"],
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
      ...(authoring_resource ? { authoring_resource } : {}),
    },
  ];
}

const TOOLS: Record<string, ConversationTool> = Object.fromEntries([
  fakeTool("inspect_connector_draft", "draft_write", "connector"),
  fakeTool("probe_connector_draft", "draft_write", "connector"),
  fakeTool("save_connector_draft", "tenant_write", "connector"),
  fakeTool("save_workflow_draft", "tenant_write", "workflow"),
  fakeTool("delete_workflow", "tenant_write"),
  fakeTool("create_schedule", "tenant_write"),
]);

function params(stage: string): StepRouterParams {
  return {
    stepNumber: 1,
    steps: [],
    messages: [],
    // biome-ignore lint/suspicious/noExplicitAny: not exercised by the router
    model: {} as any,
    tenantDefaultModelId: "claude-sonnet-4-5",
    provider: "anthropic" as LlmProviderKind,
    toolsByName: TOOLS,
    signals: { stage, surface: "mcp" } as StepRouterParams["signals"],
  };
}

describe("bug #1058: connector saves remain reachable", () => {
  for (const stage of [
    "connector_draft_started",
    "connector_inspected",
    "connector_validated",
    "connector_authenticated",
    "connector_probed",
  ] as const) {
    test(stage, () => {
      const active = prepareStep(params(stage))?.activeTools;
      expect(active).toContain("save_connector_draft");
      expect(active).not.toContain("delete_workflow");
      expect(active).not.toContain("save_workflow_draft");
      expect(active).not.toContain("create_schedule");
    });
  }
});
