import { describe, expect, test } from "bun:test";
import {
  cardId,
  conversationId,
  isUuid,
  parseCardId,
  parseConversationId,
  parseRunId,
  parseTaskId,
  parseTenantId,
  parseWorkflowId,
  runId,
  taskId,
  tenantId,
  type WorkflowId,
  workflowId,
} from "./ids.ts";

const V4 = "3f2b8c1e-7d4a-4f6b-9c2d-1a5e8b7c6d40";
const V7 = "01936b2a-5f3c-7a1b-8d4e-2c6f9a0b1e3d";

describe("isUuid", () => {
  test("accepts RFC 9562 versions, nil and max, in any case", () => {
    for (const id of [
      V4,
      V7,
      V4.toUpperCase(),
      "00000000-0000-0000-0000-000000000000",
      "ffffffff-ffff-ffff-ffff-ffffffffffff",
    ]) {
      expect(isUuid(id)).toBe(true);
    }
  });

  test("rejects other shapes and non-strings", () => {
    for (const value of [
      "",
      "wf_123",
      ` ${V4}`,
      V4.slice(0, -1),
      "3f2b8c1e-7d4a-0f6b-9c2d-1a5e8b7c6d40",
      "3f2b8c1e-7d4a-4f6b-7c2d-1a5e8b7c6d40",
      42,
      null,
      undefined,
    ]) {
      expect(isUuid(value)).toBe(false);
    }
  });
});

describe("branded id constructors", () => {
  const parsers = [
    ["workflow", parseWorkflowId],
    ["run", parseRunId],
    ["task", parseTaskId],
    ["conversation", parseConversationId],
    ["tenant", parseTenantId],
    ["card", parseCardId],
  ] as const;

  test.each(parsers)("parse %s id keeps a valid value unchanged", (_kind, parse) => {
    const parsed = parse(V4);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(String(parsed.value)).toBe(V4);
  });

  test.each(parsers)("parse %s id names the kind on failure", (kind, parse) => {
    expect(parse("nope")).toEqual({
      ok: false,
      error: { kind, reason: "not-a-uuid", input: "nope" },
    });
  });

  test("throwing constructors return the same string or throw a TypeError", () => {
    for (const make of [workflowId, runId, taskId, conversationId, tenantId, cardId]) {
      expect(String(make(V7))).toBe(V7);
      expect(() => make("x")).toThrow(TypeError);
    }
  });

  test("a branded id stays assignable to string for API callers", () => {
    const id: WorkflowId = workflowId(V4);
    const plain: string = id;
    expect(plain).toBe(V4);
  });
});
