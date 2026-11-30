import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SKILL_PATH = fileURLToPath(new URL("../connector-creation-guidance.md", import.meta.url));
const body = readFileSync(SKILL_PATH, "utf8");

describe("connector-creation-guidance dialogue rules", () => {
  it("normalizes an open server to no authentication without repeating the question", () => {
    expect(body).toContain("Treat `offen`, `open`, `no auth`");
    expect(body).toContain('`auth_type: "none"`');
    expect(body).toContain("do not ask the same question\n  again");
    expect(body).toContain(
      "If the operator supplies the connector name in the same reply, retain\n  both facts",
    );
  });

  it("distinguishes the engine inbound MCP URL from an outbound connector target", () => {
    expect(body).toContain("${engine_url}/mcp");
    expect(body).toContain("It is\n  not a recommended outbound connector target");
    expect(body).toContain(
      "Only\n  create that self-connection when the operator explicitly confirms it is\n  intentional",
    );
  });
});
