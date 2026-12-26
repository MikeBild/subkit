import { expect, test } from "bun:test";
import { decideDeviceTool } from "../../instruction-cover/device-decision.ts";
import { chatJob, chatRequest } from "../../instruction-cover/job.ts";
import { deviceToolSpec } from "./catalog.ts";
import { personalBoundary } from "./palette.ts";
import { assembleDeviceStep } from "./step.ts";

const NOW = new Date("2026-11-21T10:00:00Z");

function click(role: string, name: string, href: string | null = null) {
  const tool = deviceToolSpec("browser_press");
  if (!tool) throw new Error("browser_press");
  return assembleDeviceStep({
    tool,
    input: { action: "click", ref: "e1" },
    job_id: "job",
    element: { role, name, href },
    page_origin: "https://example.com",
    app: null,
    filled: [],
  });
}

function decision(assembled: ReturnType<typeof click>) {
  const message = { id: "m1", kind: "message" as const, text: "look around on example.com" };
  return decideDeviceTool({
    request: chatRequest([message], [], "UTC"),
    job: { ...chatJob({ anchor_id: "job", anchor_at: NOW }), device: personalBoundary([]) },
    assembled,
    ask_before_writing: false,
    now: NOW,
  }).decision;
}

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
