import { describe, expect, test } from "bun:test";
import {
  CORRELATION_KEY_MAX_LENGTH,
  type CorrelatedConversation,
  correlationConflictReason,
  normalizeCorrelationKey,
} from "./correlation.ts";

const held: CorrelatedConversation = {
  conversation_id: "c-1",
  title: null,
  status: "committed",
  target_workflow_id: "wf-1",
  target_connector_id: "cn-1",
};

describe("normalizeCorrelationKey", () => {
  test("no key, a trimmed key, and the length limit", () => {
    expect(normalizeCorrelationKey(undefined)).toEqual({ ok: true, key: null });
    expect(normalizeCorrelationKey(" a ")).toEqual({ ok: true, key: "a" });
    expect(normalizeCorrelationKey("k".repeat(CORRELATION_KEY_MAX_LENGTH)).ok).toBe(true);
    expect(normalizeCorrelationKey("k".repeat(CORRELATION_KEY_MAX_LENGTH + 1)).ok).toBe(false);
  });

  test("blank keys and control characters are refused", () => {
    expect(normalizeCorrelationKey(" ").ok).toBe(false);
    expect(normalizeCorrelationKey("a\nb").ok).toBe(false);
  });
});

describe("correlationConflictReason", () => {
  test("the same subject or an unnamed one is no conflict", () => {
    expect(correlationConflictReason(held, {})).toBeNull();
    expect(
      correlationConflictReason(held, { workflow_id: "wf-1", connector_id: "cn-1" }),
    ).toBeNull();
    expect(
      correlationConflictReason({ ...held, target_workflow_id: null }, { workflow_id: "wf-2" }),
    ).toBeNull();
  });

  test("another workflow, another connector or new clips are conflicts", () => {
    expect(correlationConflictReason(held, { workflow_id: "wf-2" })).toContain("workflow");
    expect(correlationConflictReason(held, { connector_id: "cn-2" })).toContain("connector");
    expect(correlationConflictReason(held, { intake_item_ids: ["i"] })).toContain("clips");
    expect(correlationConflictReason(held, { intake_item_ids: [] })).toBeNull();
  });
});
