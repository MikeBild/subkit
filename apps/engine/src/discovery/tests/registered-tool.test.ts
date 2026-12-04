import { describe, expect, test } from "bun:test";
import { getUnifiedRegistry } from "../../tools/index.ts";
import { registeredToolForGap, registeredToolNames } from "../registered-tool.ts";

const known = new Set(["remember_for_me", "find_my_notes", "read_my_note", "run_workflow"]);

describe("registeredToolForGap", () => {
  test("matches a registered tool name exactly", () => {
    expect(registeredToolForGap("tool.remember_for_me", known)).toBe("remember_for_me");
    expect(registeredToolForGap("run_workflow", known)).toBe("run_workflow");
    expect(registeredToolForGap("  Tool.Run-Workflow ", known)).toBe("run_workflow");
  });

  test("maps invented personal-notes names to the registered tool", () => {
    expect(registeredToolForGap("tool.save_my_note", known)).toBe("remember_for_me");
    expect(registeredToolForGap("tool.add_note", known)).toBe("remember_for_me");
    expect(registeredToolForGap("tool.search_my_notes", known)).toBe("find_my_notes");
    expect(registeredToolForGap("tool.get_my_note", known)).toBe("read_my_note");
  });

  test("leaves real gaps alone", () => {
    expect(registeredToolForGap("tool.create_oauth_app", known)).toBeNull();
    expect(registeredToolForGap("connector.stripe.refunds", known)).toBeNull();
    expect(registeredToolForGap("vendor_recipe.codex", known)).toBeNull();
    expect(registeredToolForGap("manifest.tenant.empty", known)).toBeNull();
    expect(registeredToolForGap("surface.remember_for_me.unsupported", known)).toBeNull();
    expect(registeredToolForGap("", known)).toBeNull();
    expect(registeredToolForGap(null, known)).toBeNull();
  });

  test("an alias only counts when its target is registered", () => {
    expect(registeredToolForGap("tool.save_my_note", new Set(["run_workflow"]))).toBeNull();
  });

  test("the live registry knows remember_for_me although MCP hides it", async () => {
    const names = await registeredToolNames();
    expect(names.has("remember_for_me")).toBe(true);
    expect(
      getUnifiedRegistry().get("remember_for_me", { surface: "mcp", mcpMode: "admin" }),
    ).toBeUndefined();
    expect(registeredToolForGap("tool.save_my_note", names)).toBe("remember_for_me");
  });
});
