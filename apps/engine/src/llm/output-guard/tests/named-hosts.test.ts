import { describe, expect, it } from "bun:test";
import { runOutputGuard } from "../index.ts";
import { hostsNamedInHistory, hostsOpenedInTurn } from "../named-hosts.ts";

const ENGINE = { engine_url: "https://subkit-api.acme.dev" };

describe("named hosts", () => {
  it("keeps a host the person asked about", () => {
    const named_hosts = hostsNamedInHistory([
      { role: "user", content: [{ type: "text", text: "Open Example.com and sum it up" }] },
    ]);
    expect(named_hosts).toEqual(["example.com"]);
    const text = "[example.com](https://example.com/) is reserved for documentation.";
    expect(runOutputGuard(text, { ...ENGINE, named_hosts }, { mode: "soft" }).text).toBe(text);
  });

  it("keeps a host the browser opened, earlier or in this turn", () => {
    const opened = {
      type: "tool-call",
      toolName: "browser_open",
      input: { url: "https://example.org/a" },
    };
    expect(hostsNamedInHistory([{ role: "assistant", content: [opened, opened] }])).toEqual([
      "example.org",
    ]);
    expect(
      hostsOpenedInTurn([
        {
          type: "tool_call_start",
          tool: "browser_open",
          input_partial: { url: "https://example.net" },
        },
        { type: "tool_result", tool: "browser_open" },
      ]),
    ).toEqual(["example.net"]);
  });

  it("does not trust hosts the model made up", () => {
    const made = { url: "https://example.com/mcp" };
    expect(
      hostsNamedInHistory([
        { role: "system", content: "example.com" },
        { role: "assistant", content: "Call example.com" },
        {
          role: "assistant",
          content: [
            null,
            { type: "text", text: "example.com" },
            { type: "tool-call", toolName: "author_workflow", input: made },
          ],
        },
        { role: "tool", content: [{ output: "example.com" }] },
        { role: "user", content: undefined },
      ]),
    ).toEqual([]);
    expect(
      hostsOpenedInTurn([
        { type: "tool_call_start", tool: "author_workflow", input_partial: made },
        { type: "tool_call_start", tool: "browser_open" },
      ]),
    ).toEqual([]);
    const other = runOutputGuard(
      "Call https://example.com/v1",
      { ...ENGINE, named_hosts: ["example.org"] },
      { mode: "soft" },
    );
    expect(other.text).toBe("Call https://subkit-api.acme.dev/v1");
  });
});
