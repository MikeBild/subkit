import { expect, test } from "bun:test";
import { runScenario } from "../live-authoring.ts";
import { LIVE_SCENARIOS, scenarioPassed, scoreScenario } from "../live-report.ts";

const spec = {
  ...LIVE_SCENARIOS.find((s) => s.slug === "mcp-oauth-connect-in-one-go")!,
  goal: "Connect the MCP server at https://example.test/mcp (OAuth), do everything now",
};
const url = "https://engine.test/v1/connectors/c_1/mcp/authorize?grant=issued";

test.each([
  ["requested endpoint", "https://example.test/mcp", "needs_sign_in", "c_1", 200, true],
  ["wrong endpoint", "https://other.test/mcp", "needs_sign_in", "c_1", 200, false],
  ["different path", "https://example.test/mcp/", "needs_sign_in", "c_1", 200, false],
  ["active connector", "https://example.test/mcp", "connected", "c_1", 200, false],
  ["wrong identity", "https://example.test/mcp", "needs_sign_in", "c_2", 200, false],
  ["missing connector", "https://example.test/mcp", "needs_sign_in", "c_1", 404, false],
  ["failed read", "https://example.test/mcp", "needs_sign_in", "c_1", 500, false],
] as const)(
  "bug #1060: persisted %s determines OAuth eval verdict",
  async (_name, base_url, state, id, status, passed) => {
    const observed = await runScenario(
      {
        engine_url: "https://engine.test",
        async request(path, init) {
          if (path === "/v1/conversations" && init?.method === "POST") {
            return Response.json({
              conversation: { id: "conv_1" },
              status: "completed",
              events: [
                {
                  type: "tool_result",
                  call_id: "save",
                  tool: "save_connector_draft",
                  output: {
                    ok: true,
                    data: {
                      connector: { id: "c_1" },
                      sign_in: { state: "needs_sign_in", start: url },
                    },
                  },
                },
                { type: "text_delta", text: url },
              ],
            });
          }
          if (path === "/v1/conversations/conv_1")
            return Response.json({ created_resources: [{ kind: "connector", id: "c_1" }] });
          if (path === "/v1/connectors/c_1")
            return Response.json(
              {
                id,
                base_url,
                driver: "mcp",
                auth_type: "oauth2",
                needs_reauth: state === "needs_sign_in",
                auth_failed_reason: state === "needs_sign_in" ? "sign_in_required" : null,
              },
              { status },
            );
          throw new Error(`Unexpected request: ${path}`);
        },
      },
      { ...spec, follow_up_turns: [] },
    );
    expect(scenarioPassed(scoreScenario(spec, observed))).toBe(passed);
  },
);
