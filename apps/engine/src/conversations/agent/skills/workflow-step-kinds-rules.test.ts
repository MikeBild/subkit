import { describe, expect, test } from "bun:test";
import type { StepDef } from "../../../workflows/types.ts";
import { loadAgentSkills } from "./index.ts";

const text = loadAgentSkills(["workflow-step-kinds"]);

const STEP_KINDS: Record<StepDef["kind"], true> = {
  request: true,
  transform: true,
  call: true,
  wait: true,
  wait_for_event: true,
  branch: true,
  parallel: true,
  model: true,
  web_search: true,
  notify_once: true,
};

describe("workflow-step-kinds skill", () => {
  test("names every step kind the workflow schema accepts, with the right count", () => {
    const kinds = Object.keys(STEP_KINDS);
    for (const kind of kinds) expect(text).toContain(`  - \`${kind}\`:`);
    expect(text).toContain(`Valid kinds (${kinds.length} total)`);
  });

  test("teaches the Web watcher → email recipe from goal to schedule", () => {
    expect(text).toContain("web-watcher-to-email");
    expect(text).toContain("empty_result_ok: true");
    expect(text).toContain('response_format: "feed"');
    expect(text).toContain("commit_after");
  });

  test("bug #1793: teaches the declared delivery and the question for a missing recipient", () => {
    const watcher = text.split("\n").find((line) => line.startsWith("- Web watcher → email"));
    expect(watcher).toContain("`report_delivery`");
    expect(watcher).toMatch(/same literal recipient and sender/);
    expect(watcher).toMatch(/names no recipient[^.]*ask for it once[^.]*before the preview/);
  });

  test("names a missing web search capability instead of falling back", () => {
    expect(text).toMatch(/no OpenAI or Anthropic AI connection/);
    expect(text).toMatch(/offer to connect/);
    expect(text).toMatch(/never replace `web_search` with scraping/);
    expect(text).toContain("`web_search_gaps`");
  });
});
