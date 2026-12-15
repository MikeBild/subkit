import { describe, expect, test } from "bun:test";
import { ConversationTurnInProgressError } from "../../conversations/index.ts";
import type { CorrelatedConversation } from "../../conversations/public/tool-contract.ts";
import {
  CORRELATION_KEY_CONFLICT,
  CORRELATION_KEY_MAX_LENGTH,
  correlationConflict,
  normalizeCorrelationKey,
  openConversationHint,
  resumeCorrelated,
  withResumed,
} from "./conversation-correlation.ts";

const existing: CorrelatedConversation = {
  conversation_id: "c-1",
  title: "Weekly report",
  status: "active",
  target_workflow_id: "wf-1",
  target_connector_id: null,
};

const text = (body: unknown) => ({
  isError: false,
  content: [{ type: "text" as const, text: JSON.stringify(body) }],
});

const parse = (result: { content: Array<{ text: string }> }) =>
  JSON.parse(result.content[0]?.text ?? "{}") as Record<string, unknown>;

describe("normalizeCorrelationKey", () => {
  test("no key means a plain start", () => {
    expect(normalizeCorrelationKey(undefined)).toEqual({ ok: true, key: null });
  });

  test("surrounding whitespace is ignored, inner text is kept as is", () => {
    expect(normalizeCorrelationKey("  thread-7:weekly report ")).toEqual({
      ok: true,
      key: "thread-7:weekly report",
    });
    expect(normalizeCorrelationKey("Thread-7")).not.toEqual(normalizeCorrelationKey("thread-7"));
  });

  test("empty, blank, too long and control characters are refused", () => {
    for (const raw of ["", "   ", "\t\n"])
      expect(normalizeCorrelationKey(raw)).toEqual({
        ok: false,
        message: "correlation_key must not be empty",
      });
    expect(normalizeCorrelationKey("k".repeat(CORRELATION_KEY_MAX_LENGTH + 1)).ok).toBe(false);
    expect(normalizeCorrelationKey("k".repeat(CORRELATION_KEY_MAX_LENGTH))).toEqual({
      ok: true,
      key: "k".repeat(CORRELATION_KEY_MAX_LENGTH),
    });
    expect(normalizeCorrelationKey("a\u0000b").ok).toBe(false);
    expect(normalizeCorrelationKey("a\u007fb").ok).toBe(false);
  });

  test("unicode keys are allowed", () => {
    expect(normalizeCorrelationKey("报告 · 🧾")).toEqual({
      ok: true,
      key: "报告 · 🧾",
    });
  });
});

describe("correlationConflict", () => {
  test("the same or an unnamed subject continues the conversation", () => {
    expect(correlationConflict(existing, "k", {})).toBeNull();
    expect(correlationConflict(existing, "k", { workflow_id: "wf-1" })).toBeNull();
    expect(
      correlationConflict({ ...existing, target_workflow_id: null }, "k", { workflow_id: "wf-2" }),
    ).toBeNull();
  });

  test("another workflow or connector is refused and names the owner of the key", () => {
    expect(correlationConflict(existing, "k", { workflow_id: "wf-2" })).toMatchObject({
      code: CORRELATION_KEY_CONFLICT,
      conversation_id: "c-1",
      correlation_key: "k",
      existing_workflow_id: "wf-1",
    });
    expect(
      correlationConflict({ ...existing, target_connector_id: "cn-1" }, "k", {
        connector_id: "cn-2",
      })?.message,
    ).toContain("another connector");
  });

  test("collected clips cannot be attached to a running conversation", () => {
    expect(correlationConflict(existing, "k", { intake_item_ids: ["i-1"] })?.message).toContain(
      "collected clips",
    );
    expect(correlationConflict(existing, "k", { intake_item_ids: [] })).toBeNull();
  });
});

describe("openConversationHint", () => {
  const open = [
    { conversation_id: "new", title: null, status: "active" as const, updated_at: "x" },
    { conversation_id: "old", title: "Old", status: "awaiting_input" as const, updated_at: "x" },
  ];

  test("lists the other open conversations, never the one just created", () => {
    expect(openConversationHint(open, "new")?.conversations).toEqual([
      { conversation_id: "old", title: "Old", status: "awaiting_input" },
    ]);
  });

  test("says nothing when the new conversation is the only one", () => {
    expect(openConversationHint(open.slice(0, 1), "new")).toBeNull();
    expect(openConversationHint([], "new")).toBeNull();
  });
});

describe("withResumed", () => {
  test("marks a JSON reply as resumed and echoes the key", () => {
    expect(parse(withResumed(text({ conversation_id: "c-1" }), "k"))).toEqual({
      conversation_id: "c-1",
      resumed: true,
      correlation_key: "k",
    });
  });

  test("leaves replies it cannot read untouched", () => {
    const plain = { isError: true, content: [{ type: "text" as const, text: "busy" }] };
    expect(withResumed(plain, "k")).toBe(plain);
    const list = text([1, 2]);
    expect(withResumed(list, "k")).toBe(list);
    const empty = { isError: false, content: [] };
    expect(withResumed(empty, "k")).toBe(empty);
  });
});

describe("resumeCorrelated", () => {
  test("an idle conversation gets the message as its next turn", async () => {
    let appended = 0;
    const result = await resumeCorrelated({
      existing,
      key: "k",
      requested: { workflow_id: "wf-1" },
      append: async () => {
        appended += 1;
        return text({ conversation_id: "c-1", status: "working" });
      },
    });
    expect(appended).toBe(1);
    expect(parse(result)).toMatchObject({ conversation_id: "c-1", resumed: true });
  });

  test("a committed conversation continues too", async () => {
    let appended = 0;
    await resumeCorrelated({
      existing: { ...existing, status: "committed" },
      key: "k",
      requested: {},
      append: async () => {
        appended += 1;
        return text({});
      },
    });
    expect(appended).toBe(1);
  });

  test("a conflict refuses without touching the conversation", async () => {
    let appended = 0;
    const result = await resumeCorrelated({
      existing,
      key: "k",
      requested: { workflow_id: "wf-2" },
      append: async () => {
        appended += 1;
        return text({});
      },
    });
    expect(appended).toBe(0);
    expect(result.isError).toBe(true);
    expect(parse(result).code).toBe(CORRELATION_KEY_CONFLICT);
  });

  test("a waiting conversation points to its question and adds nothing", async () => {
    let appended = 0;
    const result = await resumeCorrelated({
      existing: { ...existing, status: "awaiting_input" },
      key: "k",
      requested: {},
      append: async () => {
        appended += 1;
        return text({});
      },
    });
    expect(appended).toBe(0);
    expect(result.isError).toBe(false);
    expect(parse(result)).toMatchObject({
      conversation_id: "c-1",
      resumed: true,
      message_appended: false,
      status: "awaiting_input",
      next_best_actions: ["conversation_get", "conversation_respond_elicitation"],
    });
  });

  test("a running turn is reported with the conversation id, never as a new start", async () => {
    const result = await resumeCorrelated({
      existing,
      key: "k",
      requested: {},
      append: async () => {
        throw new ConversationTurnInProgressError();
      },
    });
    expect(result.isError).toBe(true);
    expect(parse(result)).toMatchObject({
      code: "conversation_turn_in_progress",
      conversation_id: "c-1",
      message_appended: false,
      poll_with: "conversation_get",
    });
  });

  test("a running turn reported as error text is recognised as well", async () => {
    for (const reply of [
      "conversation_turn_in_progress: A response is already running for this conversation.",
      JSON.stringify({ code: "conversation_turn_in_progress" }),
    ]) {
      const result = await resumeCorrelated({
        existing,
        key: "k",
        requested: {},
        append: async () => ({ isError: true, content: [{ type: "text" as const, text: reply }] }),
      });
      expect(parse(result)).toMatchObject({
        code: "conversation_turn_in_progress",
        conversation_id: "c-1",
      });
    }
  });

  test("other refusals of the append pass through unchanged", async () => {
    const refused = { isError: true, content: [{ type: "text" as const, text: "not allowed" }] };
    const result = await resumeCorrelated({
      existing,
      key: "k",
      requested: {},
      append: async () => refused,
    });
    expect(result).toBe(refused);
  });

  test("other failures are not swallowed", async () => {
    await expect(
      resumeCorrelated({
        existing,
        key: "k",
        requested: {},
        append: async () => {
          throw new Error("boom");
        },
      }),
    ).rejects.toThrow("boom");
  });
});
