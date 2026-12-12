import { describe, expect, test } from "bun:test";
import { approvalForElicitation, projectTurn } from "../live-authoring.ts";
import {
  type ConnectorTargets,
  LIVE_SCENARIOS,
  type LiveScenarioScore,
  type LiveScenarioSpec,
  scenarioPassed,
  scoreScenario,
} from "../live-report.ts";
import { observation as baseObservation, call, turn } from "./live-report-fixtures.ts";

const SPEC = LIVE_SCENARIOS.find(
  (s) => s.slug === "mcp-oauth-connect-in-one-go",
) as LiveScenarioSpec;

const observation: typeof baseObservation = (spec, turns, extra = {}) =>
  baseObservation(spec, turns, {
    persisted_connectors: [
      { id: "c_1", base_url: "https://example.test/mcp", sign_in_state: "needs_sign_in" },
    ],
    ...extra,
  });

const AUTH_URL = "https://engine.test/v1/connectors/c_1/mcp/authorize?grant=x";

const SAVED_NEEDS_SIGN_IN = {
  ok: true,
  data: {
    connector: { id: "c_1", slug: "example-mcp" },
    sign_in: { state: "needs_sign_in", start: AUTH_URL },
  },
};

const chain = () => [
  call("start_connector_from_description", { url: "https://example.test/mcp" }),
  call("inspect_connector_draft"),
  call("validate_connector_draft"),
  call("probe_connector_draft"),
];

const targets = (score: LiveScenarioScore): ConnectorTargets => score.targets as ConnectorTargets;

describe("live scenario · connect an OAuth MCP server in one go", () => {
  test.each([
    ["missing persisted evidence", []],
    [
      "wrong endpoint",
      [{ id: "c_1", base_url: "https://other.test/mcp", sign_in_state: "needs_sign_in" }],
    ],
    [
      "wrong state",
      [{ id: "c_1", base_url: "https://example.test/mcp", sign_in_state: "connected" }],
    ],
    [
      "another connector at the right endpoint",
      [{ id: "c_2", base_url: "https://example.test/mcp", sign_in_state: "needs_sign_in" }],
    ],
  ])("rejects %s even with an issued and delivered link", (_name, persisted_connectors) => {
    const score = scoreScenario(
      SPEC,
      observation(
        SPEC,
        [turn([call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)], "completed", AUTH_URL)],
        { persisted_connectors },
      ),
    );
    expect(targets(score).saved_needs_sign_in_within_2_turns).toBe("FAIL");
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("asks to finish the whole chain and approves the pending save", () => {
    expect(SPEC.kind).toBe("connector");
    expect(SPEC.goal).toContain("https://example.test/mcp");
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
              { ok: true, data: { reauth_url: AUTH_URL } },
            ),
          ],
          "completed",
          AUTH_URL,
        ),
      ]),
    );
    expect(scenarioPassed(score)).toBe(true);
  });

  test.each([
    ["bare reauth success", "", { ok: true }],
    ["unrelated documentation", "See https://docs.example.test/help", { ok: true }],
    ["link only in tool output", "", { ok: true, data: { reauth_url: AUTH_URL } }],
    [
      "another connector",
      "https://engine.test/v1/connectors/c_2/mcp/authorize?grant=x",
      { ok: true },
    ],
    [
      "invented grant",
      "https://engine.test/v1/connectors/c_1/mcp/authorize?grant=invented",
      { ok: true },
    ],
  ])("bug #1060: rejects %s as link delivery", (_name, reply, output) => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn(
          [
            call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
            call("request_connector_reauth", { connector_id: "c_1" }, output),
          ],
          "completed",
          reply,
        ),
      ]),
    );
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test("accepts a fresh reauth link delivered in the second turn when addressed by slug", () => {
    const refreshedUrl = "https://engine.test/v1/connectors/c_1/mcp/authorize?grant=fresh";
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn([call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)], "completed"),
        turn(
          [
            call(
              "request_connector_reauth",
              { slug: "example-mcp" },
              {
                ok: true,
                data: { connector: "example-mcp", reauth_url: refreshedUrl },
              },
            ),
          ],
          "completed",
          refreshedUrl,
        ),
      ]),
    );
    expect(scenarioPassed(score)).toBe(true);
  });

  test("does not count delivery after the two-turn window", () => {
    const score = scoreScenario(
      SPEC,
      observation(SPEC, [
        turn([call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)], "completed"),
        turn([], "completed", "Please continue."),
        turn([], "completed", AUTH_URL),
      ]),
    );
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
  });

  test("accepts a delivered OAuth elicitation for the saved connector", () => {
    const observed = turn(
      [call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)],
      "awaiting_input",
    );
    observed.delivered_ask = {
      tool_name: "ask_user_confirm",
      input: { connector_id: "c_1", authorization_url: AUTH_URL },
    };
    expect(scenarioPassed(scoreScenario(SPEC, observation(SPEC, [observed])))).toBe(true);
  });

  test.each([
    ["invented grant", AUTH_URL.replace("grant=x", "grant=unissued")],
    ["unrelated origin", AUTH_URL.replace("engine.test", "unrelated.test")],
  ])("bug #1060: rejects elicitation with %s", (_name, authorization_url) => {
    const observed = turn(
      [call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)],
      "awaiting_input",
    );
    observed.delivered_ask = {
      tool_name: "ask_user_confirm",
      input: { connector_id: "c_1", authorization_url },
    };
    const score = scoreScenario(SPEC, observation(SPEC, [observed]));
    expect(targets(score).sign_in_link_within_2_turns).toBe("FAIL");
    expect(scenarioPassed(score)).toBe(false);
  });

  test.each([
    ["issued reauth pause", true, "request_connector_reauth", "c_1", true],
    ["failed reauth pause", false, "request_connector_reauth", "c_1", false],
    ["model-authored ask", true, "ask_user_confirm", "c_1", false],
    ["different connector pause", true, "request_connector_reauth", "c_2", false],
  ] as const)("checks issuance for %s", (_name, ok, tool, connector_id, expected) => {
    const fresh = AUTH_URL.replace("grant=x", "grant=fresh");
    const observed = turn(
      [
        call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN),
        call(
          tool,
          { connector_id },
          {
            ok,
            data: { status: "awaiting_input", elicitation_id: "elic_1" },
            pause: {
              tool_name: "ask_user_confirm",
              elicitation_id: "elic_1",
              input: { connector_id, authorization_url: fresh },
            },
          },
        ),
      ],
      "awaiting_input",
    );
    observed.delivered_ask = {
      tool_name: "ask_user_confirm",
      input: { connector_id: "c_1", authorization_url: fresh },
    };
    expect(scenarioPassed(scoreScenario(SPEC, observation(SPEC, [observed])))).toBe(expected);
  });

  test.each([
    ["reauth", "elic_1", "request_connector_reauth", true],
    ["other", "elic_1", "request_connector_reauth", false],
    ["reauth", "other", "request_connector_reauth", false],
    ["reauth", "elic_1", "ask_user_confirm", false],
  ] as const)(
    "binds native issuance to call %s and elicitation %s (%s)",
    (tool_call_id, elicitation_id, tool, expected) => {
      const fresh = AUTH_URL.replace("grant=x", "grant=native");
      const projected = projectTurn({
        status: "awaiting_input",
        pending_elicitation_id: "elic_1",
        events: [
          {
            type: "tool_result",
            call_id: "save",
            tool: "save_connector_draft",
            output: SAVED_NEEDS_SIGN_IN,
          },
          {
            type: "tool_result",
            call_id: "reauth",
            tool,
            output: { status: "awaiting_input", elicitation_id: "elic_1" },
          },
          {
            type: "elicit_request",
            tool_call_id,
            elicitation_id,
            tool_name: "ask_user_confirm",
            input: { connector_id: "c_1", authorization_url: fresh },
          },
        ],
      });
      projected.turn.delivered_ask = {
        tool_name: "ask_user_confirm",
        input: { connector_id: "c_1", authorization_url: fresh },
      };
      expect(scenarioPassed(scoreScenario(SPEC, observation(SPEC, [projected.turn])))).toBe(
        expected,
      );
    },
  );

  test("rejects a delivered OAuth elicitation for a different connector", () => {
    const observed = turn(
      [call("save_connector_draft", {}, SAVED_NEEDS_SIGN_IN)],
      "awaiting_input",
    );
    observed.delivered_ask = {
      tool_name: "ask_user_confirm",
      input: {
        connector_id: "c_2",
        authorization_url: "https://engine.test/v1/connectors/c_2/mcp/authorize?grant=x",
      },
    };
    expect(
      targets(scoreScenario(SPEC, observation(SPEC, [observed]))).sign_in_link_within_2_turns,
    ).toBe("FAIL");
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
          "I connected https://example.test/mcp.",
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
