import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs, { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHeadless } from "../headless.ts";
import { pendingNoticeMessage } from "../ink-app/elicit-transcript.ts";
import { renderFrame } from "../repl/frame-render.ts";

const LINK = "http://engine.local/v1/tool-approvals/decide?grant=skag_abcdefghijklmnopqrstuvwxyz";

const CARD_INPUT = {
  question: "Save, turn on in production and run once?",
  kind: "save_workflow_draft",
  summary: "Save, turn on and run",
  commit_intent: { kind: "save_workflow_draft", payload: {} },
  draft_digest: "digest",
  approval_url: LINK,
  final_run_link: { approval_id: "11111111-1111-4111-8111-111111111111" },
};

const ELICIT = {
  type: "elicit_request",
  elicitation_id: "22222222-2222-4222-8222-222222222222",
  tool_call_id: "33333333-3333-4333-8333-333333333333",
  tool_name: "ask_user_confirm",
  summary: "Save, turn on and run",
  input: CARD_INPUT,
};

let tmpDir: string;
let originalFetch: typeof globalThis.fetch;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "subkit-headless-final-run-link-"));
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

function finalCardTurn(): Response {
  const encoder = new TextEncoder();
  const frame = (event: string, data: unknown) =>
    encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(
          frame("conversation_started", {
            conversation: { id: "conv-final", title: null, model: null },
          }),
        );
        controller.enqueue(
          frame("message", {
            type: "message",
            role: "assistant",
            content: { text: "The trial run worked. Open the link in SubKit." },
          }),
        );
        controller.enqueue(frame("message", ELICIT));
        controller.enqueue(frame("message", { type: "completed", status: "awaiting_input" }));
        controller.enqueue(frame("outcome", { status: "awaiting_input" }));
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

describe("the CLI prints the link to the final card", () => {
  test("a one-shot text turn prints the link after the answer", async () => {
    globalThis.fetch = (async () => finalCardTurn()) as unknown as typeof globalThis.fetch;
    const stdout: string[] = [];
    await runHeadless({
      profile: {
        name: "default",
        engine_url: "http://engine.local",
        api_key: "test-key",
        active_tenant_id: "tenant-1",
      },
      prompt: "build the weather workflow",
      output: "text",
      cwd: tmpDir,
      noMemory: true,
      quiet: true,
      stdout: { write: (s) => void stdout.push(s) },
      stderr: { write: () => {} },
    });
    const printed = stdout.join("");
    expect(printed).toContain("Open the link in SubKit.");
    expect(printed).toContain(`Confirm the final run in SubKit: ${LINK}`);
  });

  test("the REPL frame shows the link instead of a respond command", () => {
    const lines: string[] = [];
    renderFrame(ELICIT as never, (line) => void lines.push(line));
    const text = lines.join("\n");
    expect(text).toContain("Confirm the final run in SubKit:");
    expect(text).toContain(LINK);
    expect(text).not.toContain("/respond");
  });

  test("the REPL notice names the link while the card is open", () => {
    const notice = pendingNoticeMessage({
      id: ELICIT.elicitation_id,
      tool_name: "ask_user_confirm",
      summary: ELICIT.summary,
      input: CARD_INPUT,
    });
    expect(notice).toContain(LINK);
  });
});
