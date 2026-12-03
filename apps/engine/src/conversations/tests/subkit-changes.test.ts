import { describe, expect, test } from "bun:test";
import { getUnifiedRegistry, policyDecide } from "../../tools/index.ts";
import { DANGEROUS_TOOLS } from "../dangerous-tools.ts";
import {
  carriesCredential,
  changeAlwaysAsks,
  isReversibleSubkitChange,
  SUBKIT_CHANGE_CLASSES,
} from "../subkit-changes.ts";

function mcpTools() {
  const tools = new Map<string, "draft_write" | "tenant_read" | "tenant_write">();
  for (const mcpMode of ["product", "authoring", "admin"] as const)
    for (const tool of getUnifiedRegistry().list({ surface: "mcp", mcpMode }))
      tools.set(tool.name, tool.category);
  return tools;
}

function mcpWriteTools(): string[] {
  return [...mcpTools()]
    .filter(([, category]) => category === "tenant_write")
    .map(([name]) => name)
    .sort();
}

describe("classification of SubKit changes from AI clients", () => {
  test("every MCP write tool is classified explicitly", () => {
    const missing = mcpWriteTools().filter((name) => !(name in SUBKIT_CHANGE_CLASSES));
    expect(missing).toEqual([]);
  });

  test("the fixed rail is never reversible", () => {
    for (const tool of DANGEROUS_TOOLS) {
      expect(SUBKIT_CHANGE_CLASSES[tool]).toBe("always_asks");
      expect(isReversibleSubkitChange(tool)).toBe(false);
      expect(changeAlwaysAsks(tool)).toBe(true);
    }
  });

  test("deleting, credentials, rights, settings and production always ask", () => {
    for (const tool of [
      "delete_schedule",
      "delete_skill",
      "create_api_key",
      "authenticate_oauth",
      "edit_role",
      "subkit_update_setting",
      "update_connector",
      "promote_connector",
      "update_subscription",
      "publish_skill",
      "apply_package_import",
    ]) {
      expect(isReversibleSubkitChange(tool)).toBe(false);
      expect(changeAlwaysAsks(tool)).toBe(true);
    }
  });

  test("outside MCP only the fixed rail is marked as always asking", () => {
    expect(changeAlwaysAsks("update_connector", "chat")).toBe(false);
    expect(changeAlwaysAsks("delete_workflow", "chat")).toBe(true);
  });

  test("runs and exports are not SubKit changes and never become reversible", () => {
    for (const tool of ["run_workflow", "run_task", "rerun_execution", "export_tenant_package"]) {
      expect(SUBKIT_CHANGE_CLASSES[tool]).toBe("not_covered");
      expect(isReversibleSubkitChange(tool)).toBe(false);
      expect(changeAlwaysAsks(tool)).toBe(false);
    }
  });

  test("every reversible tool reaches the setting with ordinary inputs", () => {
    const tools = mcpTools();
    for (const [tool, kind] of Object.entries(SUBKIT_CHANGE_CLASSES)) {
      if (kind !== "reversible") continue;
      const category = tools.get(tool);
      expect(category).toBe("tenant_write");
      const decision = policyDecide({
        tool,
        category: category ?? "tenant_write",
        surface: "mcp",
        args: {},
      });
      expect(decision.kind === "proceed" || decision.rule === "write_gate").toBe(true);
    }
  });

  test("reversible create and update tools are the only ones the setting covers", () => {
    for (const tool of ["save_task", "update_workflow", "restore_workflow_version", "update_skill"])
      expect(isReversibleSubkitChange(tool)).toBe(true);
    expect(isReversibleSubkitChange("mcp_github__create_issue")).toBe(false);
    expect(isReversibleSubkitChange("wf_morning_digest")).toBe(false);
    expect(isReversibleSubkitChange("unknown_tool")).toBe(false);
  });
});

describe("credential detection in a reversible change", () => {
  test("a credential under a sensitive key or in a secret-shaped value is found", () => {
    expect(carriesCredential({ config: { api_key: "abc" } })).toBe(true);
    expect(carriesCredential({ headers: [{ Authorization: "Bearer x" }] })).toBe(true);
    expect(carriesCredential({ password: "hunter2" })).toBe(true);
    expect(
      carriesCredential({ note: "use ghp_0123456789abcdefghijklmnopqrstuvwxyzAB as token" }),
    ).toBe(true);
  });

  test("ordinary inputs and empty sensitive keys are not credentials", () => {
    expect(carriesCredential({ name: "Morning digest", max_tokens: 400 })).toBe(false);
    expect(carriesCredential({ config: { api_key: "" } })).toBe(false);
    expect(carriesCredential({ steps: [{ id: "a", run: "fetch" }] })).toBe(false);
  });

  test("a nesting deeper than the scan reaches is treated as a credential", () => {
    let deep: Record<string, unknown> = { leaf: "x" };
    for (let i = 0; i < 20; i += 1) deep = { next: deep };
    expect(carriesCredential(deep)).toBe(true);
  });
});
