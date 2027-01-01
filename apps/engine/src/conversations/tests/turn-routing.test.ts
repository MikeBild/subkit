import { describe, expect, test } from "bun:test";
import { planTurnRouting } from "../turn-routing.ts";
import type { DraftDocument } from "../types.ts";

function draft(overrides: Partial<DraftDocument> = {}): DraftDocument {
  return {
    workflow: { name: "new-workflow", steps: [] },
    ...overrides,
  } as DraftDocument;
}

const WORKFLOW_WITH_OPTIONAL_CONNECTOR =
  "Create a workflow that fetches https://jsonplaceholder.typicode.com/users with one GET request and returns its response. " +
  "Use author_workflow, then inspect and preview the draft through dry_run_workflow. " +
  "Prepare and probe a connector first if required. Follow the normal approval and save path.";

describe("planTurnRouting", () => {
  test("routes workflow deletion to the explicit cleanup tool", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "delete new-workflow",
    });
    expect(plan.intent).toBe("tenant_write");
    expect(plan.required_grounding).toContain("delete_workflow");
    expect(plan.action).toContain("delete_workflow");
  });

  test("routes workflow archiving to unavailable-in-surface guidance", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "archive new-workflow",
    });
    expect(plan.intent).toBe("unsupported_or_unavailable");
    expect(plan.action).toContain("not exposed");
    expect(plan.notes.join(" ")).toContain("Do not claim workflow deletion is unavailable.");
  });

  test("routes MCP questions to surface help with confirmed transports", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "how to use subkit as mcp in claude code?",
    });
    expect(plan.intent).toBe("surface_help");
    expect(plan.action).toContain("/mcp");
    expect(plan.action).toContain("subkit mcp");
  });

  test.each([
    "Which tools does my MCP connector acc-three offer? I want a workflow step that calls read_docs.",
    "Show me the tools of my connector acc-three",
    "What tools does my MCP server offer?",
    "Welche Tools bietet mein MCP-Connector acc-three an?",
  ])("routes a question about the tools of a connector to inspect_mcp_connector: %s", (message) => {
    const plan = planTurnRouting({ draft: draft(), user_message: message });
    expect(plan.intent).toBe("tenant_read");
    expect(plan.required_grounding).toEqual(["inspect_mcp_connector", "list_connectors"]);
  });

  test.each([
    "Which tools does the SubKit MCP server offer?",
    "how to use subkit as mcp in claude code?",
  ])("a question about SubKit's own MCP server stays surface help: %s", (message) => {
    expect(planTurnRouting({ draft: draft(), user_message: message }).intent).toBe("surface_help");
  });

  test("routes schedule questions to the real schedule tool surface", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "How to run a workflow scheduled?",
    });
    expect(plan.intent).toBe("surface_help");
    expect(plan.action).toContain("create_schedule");
    expect(plan.required_grounding).toContain(
      "apps/engine/src/conversations/tools/engine-api/writes/schedules.ts",
    );
  });

  test("routes schedule mutations to explicit schedule tools", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "schedule this workflow every hour",
    });
    expect(plan.intent).toBe("tenant_write");
    expect(plan.action).toContain("create_schedule");
    expect(plan.required_grounding).toContain("list_workflows");
  });

  test("an on-demand workflow with no schedule stays in authoring", () => {
    const plan = planTurnRouting({
      draft: draft({ mode: "workflow_authoring" }),
      user_message: "No schedule, run it on demand.",
    });
    expect(plan.intent).toBe("author_workflow");
    expect(plan.action).toContain("ask_user_form");
  });

  test("a workflow request assumes public defaults and ends with a preview", () => {
    const plan = planTurnRouting({
      draft: null,
      user_message: "schreibe mir einen workflow der mir das wetter von morgen in berlin ausgibt",
    });
    expect(plan.intent).toBe("author_workflow");
    expect(plan.action).toContain("public source that needs no key");
    expect(plan.action).toContain("dry_run_workflow");
    expect(plan.action).not.toContain("data source together");
  });

  test("an agent request builds, tries and stores the agent in one turn", () => {
    const plan = planTurnRouting({
      draft: null,
      user_message: "erstelle mir einen Agenten, der jeden Morgen das Wetter in Berlin meldet",
    });
    expect(plan.intent).toBe("author_agent");
    expect(plan.action).toContain("save_task");
    expect(plan.action).toContain("dry_run_workflow");
  });

  test("routes schedule inspection to list_schedules", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "list schedules",
    });
    expect(plan.intent).toBe("tenant_read");
    expect(plan.action).toContain("list_schedules");
  });

  test("stays in workflow authoring when the draft is already in progress", () => {
    const plan = planTurnRouting({
      draft: draft({ mode: "workflow_authoring" }),
      user_message: "continue",
    });
    expect(plan.intent).toBe("author_workflow");
    expect(plan.required_grounding).toContain("inspect_workflow_draft");
  });

  test("prioritizes explicit workflow creation over supplemental connector preparation", () => {
    expect(
      planTurnRouting({
        draft: draft(),
        user_message: WORKFLOW_WITH_OPTIONAL_CONNECTOR,
      }).intent,
    ).toBe("author_workflow");
    expect(
      planTurnRouting({
        draft: draft({ mode: "workflow_authoring" }),
        user_message: WORKFLOW_WITH_OPTIONAL_CONNECTOR,
      }).intent,
    ).toBe("author_workflow");
    expect(
      planTurnRouting({
        draft: draft({ mode: "connector_authoring" }),
        user_message: WORKFLOW_WITH_OPTIONAL_CONNECTOR,
      }).intent,
    ).toBe("author_connector");
  });

  test("keeps connector creation and connector-only preparation in connector authoring", () => {
    expect(
      planTurnRouting({
        draft: draft(),
        user_message: "Create a connector for the daily-report workflow.",
      }).intent,
    ).toBe("author_connector");
    expect(
      planTurnRouting({
        draft: draft(),
        user_message: "Prepare and probe a connector first if required.",
      }).intent,
    ).toBe("author_connector");
  });

  test("keeps an active workflow draft ahead of a connector-only request", () => {
    expect(
      planTurnRouting({
        draft: draft({ mode: "workflow_authoring" }),
        user_message: "Create a connector for the daily-report workflow.",
      }).intent,
    ).toBe("author_workflow");
  });

  test("routes generic capability questions to tenant-grounded guidance", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "what can i do?",
    });
    expect(plan.intent).toBe("surface_help");
    expect(plan.required_grounding).toContain("get_engine_status");
    expect(plan.notes.join(" ")).toContain("actual tenant state");
  });

  test("routes self-inventory (skills) to catalog-grounded enumeration", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "which skills do you have?",
    });
    expect(plan.intent).toBe("tenant_read");
    expect(plan.required_grounding).toContain("list_skills");
    expect(plan.required_grounding).toContain("list_knowledge_sources");
    expect(plan.notes.join(" ")).toContain("Never invent");
  });

  test("routes self-inventory (knowledge sources) to catalog-grounded enumeration", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "what knowledge sources are built-in?",
    });
    expect(plan.intent).toBe("tenant_read");
    expect(plan.required_grounding).toContain("list_knowledge_sources");
  });

  test("does NOT hijack a concept question into inventory enumeration", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "what is a skill?",
    });
    expect(plan.intent).toBe("product_help");
  });

  test("routes a failing-run question to execution-grounded diagnosis", () => {
    const plan = planTurnRouting({
      draft: draft(),
      user_message: "why did my last run fail?",
    });
    expect(plan.intent).toBe("tenant_read");
    expect(plan.required_grounding).toContain("inspect_execution");
    expect(plan.notes.join(" ")).toContain("Do not speculate");
  });
});
