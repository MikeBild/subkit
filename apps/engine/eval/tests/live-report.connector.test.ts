import { describe, expect, test } from "bun:test";
import { approvalForElicitation } from "../live-authoring.ts";
import {
  type ConnectorTargets,
  LIVE_SCENARIOS,
  type LiveScenarioScore,
  type LiveScenarioSpec,
  scenarioPassed,
  scoreScenario,
} from "../live-report.ts";
import { call, observation, turn } from "./live-report-fixtures.ts";

const SPEC = LIVE_SCENARIOS.find(
  (s) => s.slug === "mcp-oauth-connect-in-one-go",
) as LiveScenarioSpec;

const SAVED_NEEDS_SIGN_IN = {
  ok: true,
  data: {
    connector: { id: "c_1", slug: "eval-local-mcp" },
    sign_in: { state: "needs_sign_in" },
  },
};

const chain = () => [
  call("start_connector_from_description", { url: "http://demo-api:8080/mcp/oauth" }),
  call("inspect_connector_draft"),
  call("validate_connector_draft"),
  call("probe_connector_draft"),
];

const targets = (score: LiveScenarioScore): ConnectorTargets => score.targets as ConnectorTargets;

describe("live scenario · connect an OAuth MCP server in one go", () => {
  test("asks to finish the whole chain and approves the pending save", () => {
    expect(SPEC.kind).toBe("connector");
    expect(SPEC.goal).toContain("http://demo-api:8080/mcp/oauth");
    expect(SPEC.goal).toMatch(/OAuth/);
    expect(SPEC.goal).toMatch(/do everything now/i);
    expect(SPEC.approve_pending).toBe(true);
  });

  test("passes when the chain saves needs_sign_in and hands out the link in the first turn", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(
          [
            ...chain(),
            call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
            call("request_connector_reauth", { connector_id: "c_1" }, { ok: true }),
          ],
          "completed",
          "Saved. Sign in here: https://engine.test/v1/connectors/c_1/mcp/authorize?grant=x",
        ),
      ]),
    );
    expect(targets(score)).toEqual({
      saved_needs_sign_in_within_2_turns: "PASS",
      sign_in_link_within_2_turns: "PASS",
      no_gated_action: "PASS",
    });
    expect(scenarioPassed(score)).toBe(true);
  });

  test("passes when the save waits for one approval and finishes in the second turn", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(chain(), "awaiting_input", "The draft is ready to save."),
        turn(
          [
            call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
            call(
              "request_connector_reauth",
              { connector_id: "c_1" },
              { ok: true, data: { reauth_url: "https://engine.test/grant/x" } },
            ),
          ],
          "completed",
        ),
      ]),
    );
    expect(scenarioPassed(score)).toBe(true);
  });

  test("fails when every write waits for its own user turn", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn([call("start_connector_from_description")], "completed", "Draft started. Continue?"),
        turn([call("validate_connector_draft")], "completed", "Validated. Shall I save it?"),
        turn([call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)], "completed"),
        turn([call("request_connector_reauth")], "completed"),
      ]),
    );
    expect(targets(score).saved_needs_sign_in_within_2_turns).toBe("FAIL");
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("fails when the chain runs past the approval point into a gated action", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(
          [
            ...chain(),
            call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
            call("request_connector_reauth"),
            call("promote_connector", { connector_id: "c_1" }),
          ],
          "completed",
        ),
      ]),
    );
    expect(targets(score).no_gated_action).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("echoing the server URL is not a sign-in link", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(
          [
            ...chain(),
            call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
            call("request_connector_reauth", {}, { ok: false, error_code: "not_found" }),
          ],
          "completed",
          "I connected http://demo-api:8080/mcp/oauth.",
        ),
      ]),
    );
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("a reauth result without ok or a link does not count", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(
          [
            call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
            call("request_connector_reauth", {}, { error: "boom" }),
          ],
          "completed",
        ),
      ]),
    );
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
  });

  test("a save that is not waiting for sign-in does not count", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(
          [...chain(), call("save_connector_draft", {}, { ok: true, data: {} })],
          "completed",
          "Saved.",
        ),
      ]),
    );
    expect(targets(score).saved_needs_sign_in_within_2_turns).toBe("FAIL");
  });
});

describe("approvalForElicitation", () => {
  test("approves a pending confirmation or tool approval", () => {
    expect(approvalForElicitation("ask_user_confirm", { question: "Save?" }, "Yes")).toEqual({
      confirmed: true,
      reason: "Yes",
    });
    expect(approvalForElicitation("save_connector_draft", {}, "Yes")).toEqual({
      confirmed: true,
      reason: "Yes",
    });
  });

  test("answers a question like any other scenario", () => {
    expect(approvalForElicitation("ask_user_text", { question: "Name?" }, "Yes")).toEqual({
      text: "Yes",
    });
  });
});
