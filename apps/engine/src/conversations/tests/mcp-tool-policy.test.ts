import { describe, expect, it } from "bun:test";
import { isDangerousTool } from "../dangerous-tools.ts";
import { decideToolMode, resolveToolMode } from "../tool-policies.ts";

const FAKE_MCP_TOOL = "mcp_examplemcp__create_page";
const FAKE_MCP_TOOL_2 = "mcp_acme__search_items";

describe("isDangerousTool — mcp_ prefix", () => {
  it("mcp_<ns>__<tool> is dangerous", () => {
    expect(isDangerousTool(FAKE_MCP_TOOL)).toBe(true);
  });

  it("mcp_ with deep namespace is dangerous", () => {
    expect(isDangerousTool(FAKE_MCP_TOOL_2)).toBe(true);
  });

  it("non-mcp tools that are not on the list are NOT dangerous", () => {
    expect(isDangerousTool("list_workflows")).toBe(false);
    expect(isDangerousTool("edit_workflow_patch")).toBe(false);
  });
});

describe("resolveToolMode — mcp_ tools on the default path", () => {
  it("an mcp tool still requires confirm_before_execution (dangerous gate)", () => {
    const mode = resolveToolMode({
      tool: FAKE_MCP_TOOL,
      category: "tenant_write",
      input: {},
      overrides: {},
    });
    expect(mode).toBe("confirm_before_execution");
  });

  it("a second mcp tool namespace is also gated", () => {
    const mode = resolveToolMode({
      tool: FAKE_MCP_TOOL_2,
      category: "tenant_write",
      input: {},
      overrides: {},
    });
    expect(mode).toBe("confirm_before_execution");
  });
});

describe("resolveToolMode — mcp_ tools when the person asks before writing", () => {
  it("an mcp tool resolves to confirm_before_execution", () => {
    const mode = resolveToolMode({
      tool: FAKE_MCP_TOOL,
      category: "tenant_write",
      input: {},
      overrides: {},
      ask_before_writing: true,
    });
    expect(mode).toBe("confirm_before_execution");
  });
});

describe("resolveToolMode — mcp_ tool on the default path", () => {
  it("a tenant write asks before execution", () => {
    const mode = resolveToolMode({
      tool: FAKE_MCP_TOOL,
      category: "tenant_write",
      input: {},
      overrides: {},
    });
    expect(mode).toBe("confirm_before_execution");
  });
});

describe("resolveToolMode — per-conversation overrides and the external-MCP dispatch path", () => {
  const storedNoConfirmOverride = { [FAKE_MCP_TOOL]: "no_confirm" as const };

  it("loop path: a stored no_confirm preference cannot grant external authority", () => {
    const mode = resolveToolMode({
      tool: FAKE_MCP_TOOL,
      category: "tenant_write",
      input: {},
      overrides: storedNoConfirmOverride,
    });
    expect(mode).toBe("confirm_before_execution");
  });

  it("external-MCP dispatch path: the same stored override cannot apply — empty overrides keep confirm_before_execution", () => {
    const mode = resolveToolMode({
      tool: FAKE_MCP_TOOL,
      category: "tenant_write",
      input: {},
      overrides: {},
    });
    expect(mode).toBe("confirm_before_execution");
  });
});

describe("decideToolMode — operator trust (connector_trust)", () => {
  it("a trusted mcp tool runs without confirmation, and the rule is named", () => {
    expect(
      decideToolMode({
        tool: FAKE_MCP_TOOL,
        category: "tenant_write",
        input: {},
        overrides: {},
        connector_trust: true,
      }),
    ).toEqual({ mode: "no_confirm", rule: "connector_trust" });
  });

  it("the inline-credential safeguard outranks operator trust", () => {
    expect(
      decideToolMode({
        tool: "update_connector_draft",
        category: "draft_write",
        input: { config: { api_key: "sk-inline" } },
        overrides: {},
        connector_trust: true,
      }),
    ).toEqual({ mode: "confirm_before_execution", rule: "inline_credential" });
  });

  it("without trust an mcp tool keeps confirming", () => {
    expect(
      decideToolMode({ tool: FAKE_MCP_TOOL, category: "tenant_write", input: {}, overrides: {} })
        .mode,
    ).toBe("confirm_before_execution");
  });
});
