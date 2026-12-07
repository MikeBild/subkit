import { expect, test } from "bun:test";
import type { ToolPart } from "@/components/ai-elements/tool";
import { chatReauth, reauthToResume } from "./reauth";

const origin = "https://engine.example.test";
const id = "5f47b19e-e8ec-42c7-b757-6dd4f1121ac1";
const href = `${origin}/v1/connectors/${id}/oauth/start?grant=test-token`;
const data = { reauth_url: href, expires_at: "2099-01-01T00:00:00Z", connector: "gmail" };
const part = (output: unknown, state = "output-available") =>
  ({
    type: "dynamic-tool",
    toolName: "request_connector_reauth",
    toolCallId: "reauth",
    state,
    input: {},
    output,
  }) as ToolPart;

test("reauth action carries the exact server URL and connection identity", () => {
  for (const output of [data, { ok: true, data }])
    expect(chatReauth(part(output), origin)).toEqual({
      href,
      expiresAt: data.expires_at,
      connectorId: id,
      label: "gmail",
    });
});
test("expired links keep their identity for renewal without claiming successful login", () => {
  expect(
    chatReauth(part({ ...data, expires_at: "2000-01-01T00:00:00Z" }), origin)?.connectorId,
  ).toBe(id);
});
test("does not turn errors, external URLs or malformed results into sign-in buttons", () => {
  for (const output of [
    null,
    {},
    { ok: false, data },
    { ...data, expires_at: "invalid" },
    { ...data, reauth_url: href.replace(origin, "https://attacker.example.test") },
    { ...data, reauth_url: "javascript:alert(1)" },
    { ...data, reauth_url: `${origin}/other?grant=x` },
    { ...data, reauth_url: href.split("?")[0] },
  ])
    expect(chatReauth(part(output), origin)).toBeNull();
  expect(chatReauth(part(data, "output-error"), origin)).toBeNull();
});
test("an MCP server's link opens its own sign-in route and is a sign-in button too", () => {
  const mcpHref = `${origin}/v1/connectors/${id}/mcp/authorize?grant=test-token`;
  expect(chatReauth(part({ ...data, reauth_url: mcpHref }), origin)).toEqual({
    href: mcpHref,
    expiresAt: data.expires_at,
    connectorId: id,
    label: "gmail",
  });
  const inspect = `${origin}/v1/connectors/${id}/mcp/inspect?grant=x`;
  expect(chatReauth(part({ ...data, reauth_url: inspect }), origin)).toBeNull();
});

test("a finished sign-in for the latest reconnect card continues the conversation", () => {
  const card = part(data);
  const succeeded = { connectorId: id, outcome: "succeeded" as const };
  expect(reauthToResume([card], origin, succeeded)?.connectorId).toBe(id);
  expect(reauthToResume([card], origin, { ...succeeded, outcome: "failed" })).toBeNull();
  expect(reauthToResume([card], origin, { ...succeeded, connectorId: "other" })).toBeNull();
  const later = { ...part({ ok: true }), toolName: "dry_run_workflow", toolCallId: "later" };
  expect(reauthToResume([card, later as ToolPart], origin, succeeded)).toBeNull();
});
