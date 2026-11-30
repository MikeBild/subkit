import { describe, expect, test } from "bun:test";
import { containerLoopbackHint } from "./container-hint.ts";
import { __setStdioHostForTests } from "./stdio-host.ts";

describe("containerLoopbackHint", () => {
  test("preserves protocol, port, path and query in a suggested host address", () => {
    __setStdioHostForTests({ container: true });
    try {
      expect(
        containerLoopbackHint(
          "loopback",
          "https://localhost:3100/mcp?version=1",
          "connect ECONNREFUSED",
        ),
      ).toBe(
        "Here, localhost points to the SubKit container. If the server runs on your computer, try https://host.docker.internal:3100/mcp?version=1",
      );
    } finally {
      __setStdioHostForTests(null);
    }
  });
});
