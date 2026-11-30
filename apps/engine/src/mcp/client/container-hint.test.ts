import { describe, expect, test } from "bun:test";
import { containerLoopbackHint } from "./container-hint.ts";
import { __setStdioHostForTests } from "./stdio-host.ts";

describe("containerLoopbackHint", () => {
  test.each([
    ["https://localhost:3100/mcp?version=1", "https://host.docker.internal:3100/mcp?version=1"],
    ["http://127.0.0.1:52749/health", "http://host.docker.internal:52749/health"],
    ["https://[::1]:65535/api/check", "https://host.docker.internal:65535/api/check"],
    ["https://localhost/mcp", "https://host.docker.internal/mcp"],
  ])("preserves the endpoint when suggesting a host address for %s", (target, expected) => {
    __setStdioHostForTests({ container: true });
    try {
      expect(containerLoopbackHint("loopback", target, "connect ECONNREFUSED")).toBe(
        `Here, localhost points to the SubKit container. If the server runs on your computer, try ${expected}`,
      );
    } finally {
      __setStdioHostForTests(null);
    }
  });
});
