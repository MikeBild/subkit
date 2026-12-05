import { expect, test } from "bun:test";
import { buildAuthNextPhase } from "../authoring-contract.ts";

test("bug #1058: MCP OAuth saves before handing the person a sign-in link", () => {
  const phase = buildAuthNextPhase("oauth2", {
    driver: "mcp",
    config: { mcp: { auth: { kind: "oauth2" } } },
  });
  expect(phase.next_suggested_tool).toBe("save_connector_draft");
  expect(phase.phase).toBe("save_connector");
  expect(phase.hint).toContain("needs_sign_in");
  expect(phase.hint).toContain("sign_in");
  expect(phase.hint).not.toContain("authenticate_oauth");
});

test("HTTP OAuth keeps its authentication flow", () => {
  expect(buildAuthNextPhase("oauth2", { driver: "http" }).next_suggested_tool).toBe(
    "authenticate_oauth",
  );
});
test("MCP without authentication still probes", () => {
  expect(buildAuthNextPhase("none", { driver: "mcp" }).next_suggested_tool).toBe(
    "probe_connector_draft",
  );
});
