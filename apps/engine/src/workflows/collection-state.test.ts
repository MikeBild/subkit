import { describe, expect, test } from "bun:test";
import {
  WORKFLOW_OPERATING_STATUSES,
  type WorkflowOperatingStatus,
} from "@shared/workflow-operating-status.ts";
import { WORKFLOW_COLLECTION_STATES, workflowCollectionState } from "./collection-state.ts";

const scheduled = { kind: "schedule", state: "active" } as const;
const onDemand = { kind: "request", state: "active" } as const;

const EXPECTED: Record<WorkflowOperatingStatus, string> = {
  active: "on",
  waiting_approval: "needs",
  waiting_connector: "needs",
  failing: "needs",
  repair_required: "needs",
  unapproved: "needs",
  stopped: "off",
  disabled: "off",
  unknown: "off",
};

describe("workflowCollectionState", () => {
  test("maps every operating status to exactly one state", () => {
    for (const status of WORKFLOW_OPERATING_STATUSES) {
      const state = workflowCollectionState(status, scheduled);
      expect(WORKFLOW_COLLECTION_STATES).toContain(state);
      expect(state).toBe(EXPECTED[status] as typeof state);
    }
  });

  test("an active workflow started only on demand is off", () => {
    expect(workflowCollectionState("active", onDemand)).toBe("off");
  });

  test("an active workflow whose trigger is paused or unbound is off", () => {
    expect(workflowCollectionState("active", { kind: "schedule", state: "paused" })).toBe("off");
    expect(workflowCollectionState("active", { kind: "webhook", state: "declared_unbound" })).toBe(
      "off",
    );
  });

  test("an active webhook counts as on", () => {
    expect(workflowCollectionState("active", { kind: "webhook", state: "active" })).toBe("on");
  });

  test("a failing workflow needs attention whatever its trigger", () => {
    expect(workflowCollectionState("failing", onDemand)).toBe("needs");
  });
});
