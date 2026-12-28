import { describe, expect, test } from "bun:test";
import { askAgainReasons, coveredEffects, type RunManifest, runRuleFor } from "./run-rules.ts";

const effect = (
  step_id: string,
  kind: "read" | "write" | "destructive",
  target: string | null,
) => ({
  step_id,
  effect: kind,
  target,
  driver: "http",
  operation: kind === "read" ? "GET" : "POST",
});

const manifest = (...effects: ReturnType<typeof effect>[]): RunManifest => ({ effects });

const summary = {
  state: "approved" as const,
  ready_for_new_run: true,
  authority_id: "a1",
  valid_from: "2026-12-01T10:00:00.000Z",
  workflow_version_id: "v1",
  version: 3,
  valid_until: null,
  max_runs: null,
  remaining_runs: null,
};

const record = {
  id: "a1",
  created_by: "u1",
  effect_manifest: manifest(
    effect("load", "read", "https://crm.example/contacts"),
    effect("send", "write", "https://mail.example/send"),
  ),
  target_constraints: { targets: ["https://crm.example/contacts", "https://mail.example/send"] },
};

describe("Run rows", () => {
  test("AC-1: a confirmed version shows its confirmer, validity and covered reads, writes and targets", () => {
    const row = runRuleFor({
      summary,
      record,
      workflow: { id: "w1", name: "Weekly mail", current_version: 3 },
      people: new Map([["u1", "Ada Admin"]]),
      current: null,
    });
    expect(row).toEqual({
      rule_id: "a1",
      workflow_id: "w1",
      workflow_name: "Weekly mail",
      version: 3,
      state: "confirmed",
      confirmed_by: "Ada Admin",
      since: "2026-12-01T10:00:00.000Z",
      until: null,
      max_runs: null,
      remaining_runs: null,
      reads: ["https://crm.example/contacts"],
      writes: ["https://mail.example/send"],
      targets: ["https://crm.example/contacts", "https://mail.example/send"],
      reasons: [],
    });
  });

  test("edge: an approval of a deleted user has no confirmer, shown as former member", () => {
    const row = runRuleFor({
      summary,
      record,
      workflow: { id: "w1", name: "Weekly mail", current_version: 3 },
      people: new Map(),
      current: null,
    });
    expect(row?.confirmed_by).toBeNull();
  });

  test("edge: a revoked approval is not a Run row", () => {
    expect(
      runRuleFor({
        summary: { ...summary, state: "revoked", ready_for_new_run: false },
        record,
        workflow: { id: "w1", name: "Weekly mail", current_version: 3 },
        people: new Map(),
        current: null,
      }),
    ).toBeNull();
  });

  test("AC-3: a new version that writes to a new target asks again and names the target", () => {
    const current = manifest(
      effect("load", "read", "https://crm.example/contacts"),
      effect("send", "write", "https://mail.example/send"),
      effect("post", "write", "https://chat.example/post"),
    );
    const row = runRuleFor({
      summary: { ...summary, ready_for_new_run: false },
      record,
      workflow: { id: "w1", name: "Weekly mail", current_version: 4 },
      people: new Map([["u1", "Ada Admin"]]),
      current,
    });
    expect(row?.state).toBe("asks_again");
    expect(row?.reasons).toEqual([{ kind: "new_write", target: "https://chat.example/post" }]);
  });

  test("AC-3: reasons come from the manifest difference; without one the new version is named", () => {
    const approved = record.effect_manifest;
    expect(
      askAgainReasons(
        approved,
        manifest(
          effect("load", "read", "https://crm.example/contacts"),
          effect("more", "read", "https://erp.example/orders"),
          effect("send", "write", "https://mail.example/send"),
          effect("drop", "destructive", "https://mail.example/delete"),
        ),
        { ...summary, ready_for_new_run: false },
        4,
      ),
    ).toEqual([
      { kind: "new_write", target: "https://mail.example/delete" },
      { kind: "new_read", target: "https://erp.example/orders" },
    ]);
    expect(
      askAgainReasons(approved, approved, { ...summary, ready_for_new_run: false }, 4),
    ).toEqual([{ kind: "new_version", version: 4 }]);
    expect(
      askAgainReasons(
        approved,
        null,
        { ...summary, state: "expired", ready_for_new_run: false },
        3,
      ),
    ).toEqual([{ kind: "expired" }]);
    expect(
      askAgainReasons(
        approved,
        null,
        { ...summary, state: "exhausted", ready_for_new_run: false },
        3,
      ),
    ).toEqual([{ kind: "used_up" }]);
    expect(
      askAgainReasons(
        approved,
        { effects: [...approved.effects], model_calls: [{ step_id: "ask" }] },
        { ...summary, ready_for_new_run: false },
        4,
      ),
    ).toEqual([{ kind: "model_call" }]);
  });

  test("AC-1: covered effects list each target once and fall back to the step without a target", () => {
    expect(
      coveredEffects(
        manifest(
          effect("a", "read", "https://x.example/a"),
          effect("b", "read", "https://x.example/a"),
          effect("c", "write", null),
        ),
        { targets: [] },
      ),
    ).toEqual({ reads: ["https://x.example/a"], writes: ["c"], targets: [] });
  });
});
