import { describe, expect, test } from "bun:test";
import type { ElicitationRecord } from "./elicitations.ts";
import { answeredForDraft, asksToRun } from "./final-run-mode.ts";

const DIGEST = "digest-1";

const answeredCard: ElicitationRecord = {
  id: "card-1",
  conversation_id: "conversation-1",
  tool_call_id: null,
  tool_name: "ask_user_confirm",
  summary: "final run",
  input: { draft_digest: DIGEST, commit_intent: { kind: "save_workflow_draft", payload: {} } },
  output: { action: "decline" },
  status: "resolved",
  decision_reason: null,
  delivery_last_error: null,
  delivery_attempts: 1,
  created_at: "2026-12-14T05:00:00.000Z",
};

describe("asksToRun", () => {
  for (const message of [
    "Rerun the dry run with the new input.",
    "What did the trial run return?",
    "Start a test run with 24 hours.",
    "Show the run status of the last dry_run_workflow call.",
  ]) {
    test(`a preview-only message is not a run request: ${message}`, () => {
      expect(asksToRun(message)).toBe(false);
    });
  }

  for (const message of [
    "Run it now.",
    "Turn it on and start it.",
    "Start a live run after the trial run.",
  ]) {
    test(`an explicit request is a run request: ${message}`, () => {
      expect(asksToRun(message)).toBe(true);
    });
  }

  test("a keep-off instruction is never a run request, even next to a trial run", () => {
    expect(asksToRun("The trial run is fine, but keep it disabled.")).toBe(false);
  });
});

describe("answeredForDraft", () => {
  test("a later message that only mentions the trial run keeps the answered card closed", () => {
    expect(answeredForDraft([answeredCard], DIGEST, "How did the trial run go?")).toBe(true);
  });

  test("an explicit run request reopens it", () => {
    expect(answeredForDraft([answeredCard], DIGEST, "Run it now.")).toBe(false);
  });
});
