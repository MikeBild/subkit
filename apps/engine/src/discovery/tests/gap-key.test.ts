import { describe, expect, test } from "bun:test";
import { canonicalCapabilityKey, capabilityGapKeys } from "../gap-key.ts";

const TENANT = "00000000-0000-0000-0000-000000000001";
const OTHER_TENANT = "00000000-0000-0000-0000-000000000002";

describe("discovery/gap-key", () => {
  test("reworded names of the same missing ability share one canonical key", () => {
    const variants = [
      "tool.task_run_approval",
      "tool.approve_task_run",
      "Tool.Approve-Task-Runs",
      "surface.task_run.approval.unsupported",
      "approving task runs",
    ];
    const keys = new Set(variants.map(canonicalCapabilityKey));
    expect([...keys]).toEqual(["approv run task"]);
  });

  test("different abilities keep different keys", () => {
    expect(canonicalCapabilityKey("tool.conversation_append")).not.toBe(
      canonicalCapabilityKey("tool.approve_task_run"),
    );
    expect(canonicalCapabilityKey("connector.stripe.refunds")).not.toBe(
      canonicalCapabilityKey("connector.slack.chat"),
    );
    expect(canonicalCapabilityKey("tool.create_inbound_hook")).not.toBe(
      canonicalCapabilityKey("tool.update_inbound_hook_events"),
    );
  });

  test("a name made only of generic words falls back to the raw name", () => {
    expect(canonicalCapabilityKey("tool.unsupported")).toBe("tool.unsupported");
  });

  test("fingerprints are tenant-scoped and deterministic", () => {
    const a = capabilityGapKeys(TENANT, "tool.task_run_approval", "first wording");
    const b = capabilityGapKeys(TENANT, "tool.approve_task_run", "second wording");
    const c = capabilityGapKeys(OTHER_TENANT, "tool.approve_task_run", "second wording");
    expect(a?.fingerprint).toBe(b?.fingerprint ?? "");
    expect(c?.fingerprint).not.toBe(a?.fingerprint ?? "");
    expect(a?.legacy_fingerprint).not.toBe(b?.legacy_fingerprint ?? "");
  });

  test("without a capability name the normalized request is the key", () => {
    const a = capabilityGapKeys(TENANT, null, "Refund a Stripe payment!");
    const b = capabilityGapKeys(TENANT, "  ", "refund a stripe   payment");
    expect(a?.dedup_key).toBe("refund a stripe payment");
    expect(a?.fingerprint).toBe(b?.fingerprint ?? "");
    expect(capabilityGapKeys(TENANT, null, "   ")).toBeNull();
  });
});
