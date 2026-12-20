import { describe, expect, test } from "bun:test";
import { AUDIT_KINDS, auditKindOf } from "@shared/audit-kind.ts";
import { projectAuditEntry } from "./projection.ts";
import { AuditAction } from "./types.ts";

const ACTIONS = Object.values(AuditAction);

describe("audit kinds", () => {
  test("every audit action has one of the known kinds", () => {
    expect(ACTIONS.length).toBeGreaterThan(300);
    for (const action of ACTIONS) expect(AUDIT_KINDS, action).toContain(auditKindOf(action));
  });

  test("every kind names at least one action", () => {
    const used = new Set(ACTIONS.map((action) => auditKindOf(action)));
    expect([...used].sort()).toEqual([...AUDIT_KINDS].sort());
  });

  test.each([
    ["approval.approved", "approval"],
    ["workspace.approval_classes_changed", "approval"],
    ["workspace.mcp_change_approvals_changed", "approval"],
    ["workflow.authority_granted", "approval"],
    ["skill_candidate.rejected", "approval"],
    ["execution.completed", "run"],
    ["task_run.started", "run"],
    ["schedule.created", "created"],
    ["connector.created", "created"],
    ["workflow.updated", "change"],
    ["file.downloaded", "access"],
    ["vault.item.revealed", "access"],
    ["execution.failed", "error"],
    ["auth.login_failed", "error"],
  ] as const)("%s is a %s", (action, kind) => {
    expect(auditKindOf(action)).toBe(kind);
  });

  test("a refused or failed result is an error whatever the action", () => {
    expect(auditKindOf("workflow.updated", "denied")).toBe("error");
    expect(auditKindOf("approval.approved", "error")).toBe("error");
  });

  test("the projection carries the kind", () => {
    const projected = projectAuditEntry({
      id: "a1",
      ts: new Date("2026-12-05T10:00:00Z"),
      tenant_id: "t1",
      actor_type: "user",
      actor_id: null,
      action: "connector.created",
      resource_type: "connector",
      resource_id: null,
      result: "success",
      trace_id: "trace-1",
      before: null,
      after: null,
      reason: null,
      ip: null,
      user_agent: null,
      metadata: {},
    });
    expect(projected.kind).toBe("created");
  });
});
