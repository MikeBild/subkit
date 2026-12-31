import { expect, test } from "bun:test";
import { decideDeviceTool } from "../../instruction-cover/device-decision.ts";
import { chatJob, chatRequest } from "../../instruction-cover/job.ts";
import { deviceToolSpec } from "./catalog.ts";
import { type DeviceStepRecord, filledValues } from "./history.ts";
import { personalBoundary } from "./palette.ts";
import { assembleDeviceStep, type FilledValue } from "./step.ts";

const NOW = new Date("2026-11-21T10:00:00Z");

function click(
  role: string,
  name: string,
  href: string | null = null,
  filled: readonly FilledValue[] = [],
  because?: string,
) {
  const tool = deviceToolSpec("browser_press");
  if (!tool) throw new Error("browser_press");
  return assembleDeviceStep({
    tool,
    input: { action: "click", ref: "e1", because },
    job_id: "job",
    element: { role, name, href },
    page_origin: "https://example.com",
    app: null,
    filled,
  });
}

function decide(assembled: ReturnType<typeof click>, text: string) {
  const message = { id: "m1", kind: "message" as const, text };
  return decideDeviceTool({
    request: chatRequest([message], [], "UTC"),
    job: { ...chatJob({ anchor_id: "job", anchor_at: NOW }), device: personalBoundary([]) },
    assembled,
    ask_before_writing: false,
    now: NOW,
  });
}

const decision = (assembled: ReturnType<typeof click>) =>
  decide(assembled, "look around on example.com").decision;

test.each([
  ["button", "Move to trash", null],
  ["menuitem", "In den Papierkorb", null],
  ["option", "Anyone with the link", null],
  ["button", "Close account", null],
  ["button", "Go live", null],
  ["menuitem", "Make owner", null],
  ["link", "Start now", "https://example.com/page#"],
])("a browser click on %s “%s” asks first", (role, name, href) => {
  const assembled = click(role, name, href);
  expect(assembled.step.phase).toBe("commit");
  expect(decision(assembled)).toBe("ask");
});

test.each([
  ["option", "Germany"],
  ["button", "Close dialog"],
  ["button", "Show more"],
])("a browser click on %s “%s” does not ask", (role, name) => {
  const assembled = click(role, name);
  expect(assembled.step.phase).toBe("prepare");
  expect(decision(assembled)).toBe("covered");
});

test("a finished action lifts no question and frees no recipient the person did not name", () => {
  const quote = "send the mail to anna@example.com";
  const step = (tool: string, more: Partial<DeviceStepRecord> = {}): DeviceStepRecord => ({
    tool,
    device_id: "d",
    origin: "https://example.com",
    snapshot_id: null,
    window_id: null,
    state_hash: null,
    app: null,
    refs: null,
    filled: [],
    ...more,
  });
  const fill = (value: string) => step("browser_fill", { filled: [{ field: "To", value }] });
  const send = (...newestFirst: DeviceStepRecord[]) =>
    decide(
      click("button", "Send", null, filledValues(newestFirst), quote),
      `Write a mail on example.com and ${quote}`,
    );
  const named = fill("anna@example.com");
  const unnamed = fill("x@evil.example");
  for (const between of [step("browser_press", { completed: true }), step("browser_handover")]) {
    expect(send(named, between, unnamed)).toMatchObject({
      decision: "ask",
      reason: "value_not_given",
    });
    expect(send(between, named)).toMatchObject({ decision: "ask", reason: "always_ask" });
    expect(send(named, between, named)).toMatchObject({ decision: "covered" });
  }
});
