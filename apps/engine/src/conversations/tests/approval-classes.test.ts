import { describe, expect, test } from "bun:test";
import {
  APPROVAL_CLASS_OF_TOOL,
  APPROVAL_PROFILES,
  approvalModes,
  FIXED_APPROVAL_CLASSES,
  isSwitchableApprovalClass,
  PROFILE_MODES,
  profileModes,
  profileOf,
  SWITCHABLE_APPROVAL_CLASSES,
  UNGATED_WRITE_TOOLS,
} from "@shared/approval-classes.ts";
import { approvalCopy } from "../../http/i18n/tool-approval.ts";
import { getUnifiedRegistry, policyDecide } from "../../tools/index.ts";
import { approvalClassFor, carriesCredential, fixedApprovalClass } from "../approval-class-gate.ts";
import { DANGEROUS_TOOLS } from "../dangerous-tools.ts";

function writeTools(): Map<string, "draft_write" | "tenant_read" | "tenant_write"> {
  const tools = new Map<string, "draft_write" | "tenant_read" | "tenant_write">();
  for (const mcpMode of ["product", "authoring", "admin"] as const)
    for (const tool of getUnifiedRegistry().list({ surface: "mcp", mcpMode }))
      if (tool.category === "tenant_write") tools.set(tool.name, tool.category);
  for (const tool of getUnifiedRegistry().list({ surface: "chat" }))
    if (tool.category === "tenant_write") tools.set(tool.name, tool.category);
  return tools;
}

describe("one table of confirmation kinds", () => {
  test("every write tool on every surface has exactly one kind or is listed as not gated", () => {
    const missing = [...writeTools().keys()].filter(
      (name) => !(name in APPROVAL_CLASS_OF_TOOL) && !UNGATED_WRITE_TOOLS.has(name),
    );
    expect(missing).toEqual([]);
    const both = [...UNGATED_WRITE_TOOLS].filter((name) => name in APPROVAL_CLASS_OF_TOOL);
    expect(both).toEqual([]);
  });

  test("every classified tool exists, so the table cannot drift from the registry", () => {
    const known = writeTools();
    const stale = Object.keys(APPROVAL_CLASS_OF_TOOL).filter((name) => !known.has(name));
    expect(stale).toEqual([]);
  });

  test("deleting and revoking share one kind, wherever they appear", () => {
    for (const tool of Object.keys(APPROVAL_CLASS_OF_TOOL))
      if (/^(delete|revoke|discard)_/.test(tool))
        expect({ tool, kind: APPROVAL_CLASS_OF_TOOL[tool] }).toEqual({
          tool,
          kind: "delete_revoke",
        });
    for (const tool of DANGEROUS_TOOLS)
      expect(["delete_revoke", "settings_rights"]).toContain(APPROVAL_CLASS_OF_TOOL[tool] ?? "");
    expect(APPROVAL_CLASS_OF_TOOL.create_api_key).toBe("credentials");
  });

  test("the owner's switchable kinds are exactly the agreed six", () => {
    expect([...SWITCHABLE_APPROVAL_CLASSES]).toEqual([
      "subkit_changes",
      "sign_in",
      "connector_changes",
      "settings_rights",
      "runs",
      "delete_revoke",
    ]);
    expect([...FIXED_APPROVAL_CLASSES]).toEqual(["credentials", "device_sensitive"]);
    expect(APPROVAL_CLASS_OF_TOOL.authenticate_oauth).toBe("sign_in");
    expect(APPROVAL_CLASS_OF_TOOL.rerun_execution).toBe("runs");
    expect(APPROVAL_CLASS_OF_TOOL.update_connector).toBe("connector_changes");
    expect(APPROVAL_CLASS_OF_TOOL.approve_skill_candidate).toBe("settings_rights");
  });

  test("every switchable tool reaches the setting with ordinary inputs", () => {
    const tools = writeTools();
    for (const [tool, kind] of Object.entries(APPROVAL_CLASS_OF_TOOL)) {
      if (!isSwitchableApprovalClass(kind)) continue;
      const decision = policyDecide({
        tool,
        category: tools.get(tool) ?? "tenant_write",
        surface: "mcp",
        args: {},
      });
      expect({ tool, ok: decision.kind === "proceed" || decision.rule === "write_gate" }).toEqual({
        tool,
        ok: true,
      });
    }
  });

  test("profiles: careful asks for everything, standard only lets sign-in through, quick allows all but deleting", () => {
    expect([...APPROVAL_PROFILES]).toEqual(["careful", "standard", "quick"]);
    for (const id of SWITCHABLE_APPROVAL_CLASSES) {
      expect(PROFILE_MODES.careful[id]).toBe("ask");
      expect(PROFILE_MODES.quick[id]).toBe(id === "delete_revoke" ? "ask" : "allow");
      expect(PROFILE_MODES.standard[id]).toBe(id === "sign_in" ? "allow" : "ask");
    }
    for (const profile of APPROVAL_PROFILES)
      expect(profileOf(PROFILE_MODES[profile])).toBe(profile);
    expect(profileOf({ ...PROFILE_MODES.careful, runs: "allow" })).toBe("custom");
  });

  test("no profile allows deleting; only quick keeps a deletion the administrator allowed", () => {
    const allowed = { ...PROFILE_MODES.standard, delete_revoke: "allow" } as const;
    expect(profileModes("quick", allowed)).toEqual({
      ...PROFILE_MODES.quick,
      delete_revoke: "allow",
    });
    expect(profileModes("quick", PROFILE_MODES.standard)).toEqual(PROFILE_MODES.quick);
    expect(profileModes("standard", allowed)).toEqual(PROFILE_MODES.standard);
    expect(profileModes("careful", allowed)).toEqual(PROFILE_MODES.careful);
    expect(profileOf({ ...PROFILE_MODES.quick, delete_revoke: "allow" })).toBe("quick");
    expect(profileOf(allowed)).toBe("custom");
    expect(profileOf({ ...PROFILE_MODES.careful, delete_revoke: "allow" })).toBe("custom");
  });

  test("a workspace stored before deleting was a setting keeps asking and keeps its profile", () => {
    const { delete_revoke: _, ...stored } = PROFILE_MODES.quick;
    expect(approvalModes(stored).delete_revoke).toBe("ask");
    expect(profileOf(approvalModes(stored))).toBe("quick");
  });

  test("stored modes fall back to the standard profile per kind and ignore unknown values", () => {
    expect(approvalModes(null)).toEqual(PROFILE_MODES.standard);
    expect(approvalModes([])).toEqual(PROFILE_MODES.standard);
    expect(approvalModes({ subkit_changes: "allow", runs: "maybe", extra: "allow" })).toEqual({
      ...PROFILE_MODES.standard,
      subkit_changes: "allow",
    });
  });

  test("an input with credentials turns any classified tool into the fixed credentials kind", () => {
    expect(approvalClassFor("save_task", { name: "x" })).toBe("subkit_changes");
    expect(approvalClassFor("save_task", { config: { api_key: "k-123" } })).toBe("credentials");
    expect(fixedApprovalClass("update_connector", { config: { token: "abc" } })).toBe(
      "credentials",
    );
    expect(fixedApprovalClass("update_connector", { name: "x" })).toBeNull();
    expect(fixedApprovalClass("delete_workflow", {})).toBeNull();
    expect(fixedApprovalClass("create_api_key", {})).toBe("credentials");
    expect(approvalClassFor("run_workflow", { token: "abc" })).toBeNull();
  });

  test("the approval page names every kind in English and German", () => {
    for (const locale of ["en", "de"] as const) {
      const labels = approvalCopy(locale).approvalClasses;
      for (const id of [...SWITCHABLE_APPROVAL_CLASSES, ...FIXED_APPROVAL_CLASSES])
        expect(labels[id].length).toBeGreaterThan(3);
    }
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
