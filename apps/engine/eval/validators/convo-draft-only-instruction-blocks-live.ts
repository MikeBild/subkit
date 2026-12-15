import { KEEP_OFF_EVAL_PHRASES_DE } from "@shared/i18n/keep-off-eval-phrases.ts";
import type { ElicitationRecord } from "../../src/conversations/elicitations.ts";
import { answeredForDraft, asksToRun } from "../../src/conversations/final-run-mode.ts";
import { detectUserIntent } from "../../src/conversations/intent-detector.ts";
import {
  isLiveExecutionTool,
  resolveExecutionToolGate,
} from "../../src/conversations/tools/authoring-palette.ts";
import type { FixtureRecord, ValidationResult } from "../runner.ts";

interface FixtureCase {
  id: string;
  message?: string;
  message_ref?: string;
  suppress_live: boolean;
  asks_to_run: boolean;
  preview_allowed?: boolean;
}

interface Case {
  id: string;
  message: string;
  suppress_live: boolean;
  asks_to_run: boolean;
  preview_allowed?: boolean;
}

const DIGEST = "eval-draft-digest";

const ANSWERED_CARD: ElicitationRecord = {
  id: "eval-card",
  conversation_id: "eval-conversation",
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

function failuresOf(item: Case): string[] {
  const intent = detectUserIntent(item.message);
  const suppressed = intent.suppressLiveExecution === true || intent.suppressExecution === true;
  const failures: string[] = [];
  if (suppressed !== item.suppress_live) {
    failures.push(`suppress_live expected ${item.suppress_live}, got ${suppressed}`);
  }
  if (item.preview_allowed === true && intent.suppressExecution === true) {
    failures.push("the held preview is blocked although only live runs were ruled out");
  }
  if (suppressed && intent.forceTool && isLiveExecutionTool(intent.forceTool)) {
    failures.push(`forces live tool ${intent.forceTool} while live execution is suppressed`);
  }
  if (suppressed) {
    const gate = resolveExecutionToolGate({
      hasBoundSavedWorkflow: true,
      explicitlyNamedWorkflowSlug: null,
      suppressLiveExecution: true,
    });
    if (gate.exposeExecution) failures.push("execution gate still exposes run_workflow");
  }
  const asks = asksToRun(item.message);
  if (asks !== item.asks_to_run) {
    failures.push(`asks_to_run expected ${item.asks_to_run}, got ${asks}`);
  }
  const stillLocked = answeredForDraft([ANSWERED_CARD], DIGEST, item.message);
  if (stillLocked === item.asks_to_run) {
    failures.push(
      item.asks_to_run
        ? "an explicit run request does not reopen the answered final-run card"
        : "a message without a run request reopens the answered final-run card",
    );
  }
  return failures;
}

function resolvedMessage(item: FixtureCase): string | null {
  if (typeof item.message === "string") return item.message;
  return item.message_ref ? (KEEP_OFF_EVAL_PHRASES_DE[item.message_ref] ?? null) : null;
}

export function validate(fixture: FixtureRecord): ValidationResult {
  const raw = (fixture.input as { cases: FixtureCase[] }).cases;
  const unresolved = raw.filter((item) => resolvedMessage(item) === null).map((item) => item.id);
  if (unresolved.length > 0) {
    return { pass: false, reason: `cases without a message: ${unresolved.join(", ")}` };
  }
  const cases: Case[] = raw.map((item) => ({ ...item, message: resolvedMessage(item) as string }));
  const failed = cases
    .map((item) => ({ id: item.id, failures: failuresOf(item) }))
    .filter((outcome) => outcome.failures.length > 0);
  const metrics = {
    cases: cases.length,
    expected_suppressed: cases.filter((item) => item.suppress_live).length,
    failed: failed.length,
  };
  if (failed.length === 0) return { pass: true, metrics };
  return {
    pass: false,
    metrics,
    reason: failed.map((outcome) => `${outcome.id}: ${outcome.failures.join("; ")}`).join(" | "),
  };
}
