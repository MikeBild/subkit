import { describe, expect, test } from "bun:test";
import {
  answerForElicitation,
  cardAnswerRequest,
  createEngineClient,
  type FetchLike,
  outcomeOfCardAnswer,
  parseCliArgs,
  projectTurn,
  reconcileCardActionOAuthSave,
  reconcileDetailToolCalls,
  redactEvalRecipient,
  runScenario,
  ScenarioFileEntrySchema,
  serializeEvalEvidence,
  type TurnEventLike,
} from "../live-authoring.ts";
import { scoreScenario } from "../live-report.ts";

const ENV = { SUBKIT_API_KEY: "key-under-test", SUBKIT_ENGINE_URL: "http://engine.test/" };

describe("parseCliArgs", () => {
  test("the key comes only from SUBKIT_API_KEY and never lands in the parsed arguments", () => {
    const parsed = parseCliArgs(["--engine-url", "http://e.test/"], ENV);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.args.engine_url).toBe("http://e.test");
    expect(JSON.stringify(parsed.args)).not.toContain("key-under-test");
    expect(parsed.args).toMatchObject({ trials: 1, cleanup: false, recipient: null });
  });

  test("--api-key is refused with a pointer to the environment variable", () => {
    const parsed = parseCliArgs(["--api-key", "secret"], ENV);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toContain("SUBKIT_API_KEY");
    expect(parsed.error).not.toContain("secret");
  });

  test("a missing SUBKIT_API_KEY or engine url is an error, not a prompt", () => {
    expect(parseCliArgs([], { SUBKIT_ENGINE_URL: "http://e.test" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("SUBKIT_API_KEY"),
    });
    expect(parseCliArgs([], { SUBKIT_API_KEY: "k" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("--engine-url"),
    });
  });

  test("--trials, --cleanup, --recipient and --scenario are parsed; SUBKIT_EVAL_RECIPIENT is the fallback", () => {
    const parsed = parseCliArgs(
      ["--trials", "3", "--cleanup", "--scenario", "a, b", "--recipient", "ops@acme.test"],
      ENV,
    );
    expect(parsed).toMatchObject({
      ok: true,
      args: { trials: 3, cleanup: true, scenarios: ["a", "b"], recipient: "ops@acme.test" },
    });
    expect(parseCliArgs([], { ...ENV, SUBKIT_EVAL_RECIPIENT: "env@acme.test" })).toMatchObject({
      ok: true,
      args: { recipient: "env@acme.test" },
    });
  });

  test("--trials rejects zero, negatives and non-integers; unknown flags are errors", () => {
    expect(parseCliArgs(["--trials", "0"], ENV).ok).toBe(false);
    expect(parseCliArgs(["--trials", "1.5"], ENV).ok).toBe(false);
    expect(parseCliArgs(["--trials"], ENV)).toMatchObject({
      ok: false,
      error: "--trials needs a value",
    });
    expect(parseCliArgs(["--bogus", "x"], ENV)).toMatchObject({
      ok: false,
      error: "unknown argument --bogus",
    });
  });
});

describe("ScenarioFileEntrySchema", () => {
  const base = {
    slug: "local",
    goal: "do a thing",
    connectors: [],
    content_checks: [{ name: "x", pattern: "x" }],
  };

  test("requires kind and accepts answer_turns; expect_judge_block is no longer part of the shape", () => {
    expect(ScenarioFileEntrySchema.safeParse(base).success).toBe(false);
    const parsed = ScenarioFileEntrySchema.safeParse({
      ...base,
      kind: "clarification",
      answer_turns: ["answer"],
      expect_judge_block: true,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.kind).toBe("clarification");
    expect(parsed.data.answer_turns).toEqual(["answer"]);
    expect("expect_judge_block" in parsed.data).toBe(false);
  });
});

describe("projectTurn", () => {
  const events: TurnEventLike[] = [
    { type: "message", role: "user", content: "hi" },
    { type: "tool_call_start", call_id: "c1", tool: "list_connectors" },
    { type: "tool_call_end", call_id: "c1", input: { q: "mail" } },
    { type: "tool_result", call_id: "c1", tool: "list_connectors", output: { items: [] } },
    { type: "tool_call_start", call_id: "c2", tool: "ask_user_text" },
    { type: "tool_call_end", call_id: "c2", input: { question: "Who receives it?" } },
    { type: "text_delta", text: "I need " },
    { type: "text_delta", text: "one detail." },
    {
      type: "elicit_request",
      elicitation_id: "elic_1",
      tool_name: "ask_user_text",
      input: { question: "Who receives it?" },
    },
    { type: "completed", status: "awaiting_input", usage: { turn_tokens: 1200 } },
  ];

  test("joins start/end/result by call_id, concatenates text deltas and surfaces the elicitation", () => {
    const projected = projectTurn({
      conversation: { id: "conv" },
      events,
      status: "awaiting_input",
      pending_elicitation_id: "elic_1",
    });
    expect(projected.turn.tool_calls).toEqual([
      { call_id: "c1", tool: "list_connectors", input: { q: "mail" }, output: { items: [] } },
      {
        call_id: "c2",
        tool: "ask_user_text",
        input: { question: "Who receives it?" },
        output: undefined,
      },
    ]);
    expect(projected.turn.assistant_text).toBe("I need one detail.");
    expect(projected.turn.status).toBe("awaiting_input");
    expect(projected.turn.pending_elicitation_id).toBe("elic_1");
    expect(projected.tokens).toBe(1200);
    expect(projected.elicitation).toEqual({
      id: "elic_1",
      tool_name: "ask_user_text",
      input: { question: "Who receives it?" },
    });
  });

  test("a start without end or result is not counted; status falls back to the completed event", () => {
    const projected = projectTurn({
      events: [
        { type: "tool_call_start", call_id: "orphan", tool: "author_workflow" },
        { type: "message", role: "assistant", content: [{ type: "text", text: "done" }] },
        { type: "completed", status: "committed" },
      ],
      committed_workflow_id: "wf_1",
    });
    expect(projected.turn.tool_calls).toEqual([]);
    expect(projected.turn.assistant_text).toBe("done");
    expect(projected.turn.status).toBe("committed");
    expect(projected.turn.pending_elicitation_id).toBeNull();
    expect(projected.elicitation).toBeNull();
  });

  test("without an elicit_request event the pending elicitation is typed from the last ask_user_* call", () => {
    const projected = projectTurn({
      events: [
        { type: "tool_call_end", call_id: "c9", tool: "ask_user_form", input: { fields: [] } },
        { type: "tool_result", call_id: "c9", tool: "ask_user_form", output: {} },
      ],
      status: "awaiting_input",
      pending_elicitation_id: "elic_9",
    });
    expect(projected.elicitation).toEqual({
      id: "elic_9",
      tool_name: "ask_user_form",
      input: { fields: [] },
    });
  });
});

describe("answerForElicitation", () => {
  const ANSWER = "Send it to ops@acme.test; the report is the list of my droplets.";

  test("ask_user_text → {text}", () => {
    expect(answerForElicitation("ask_user_text", { question: "?" }, ANSWER)).toEqual({
      text: ANSWER,
    });
    expect(answerForElicitation(null, undefined, ANSWER)).toEqual({ text: ANSWER });
  });

  test("ask_user_form → {values} with the e-mail routed to recipient-like fields and typed defaults elsewhere", () => {
    expect(
      answerForElicitation(
        "ask_user_form",
        {
          fields: [
            { name: "to", label: "Recipient e-mail", type: "text", required: true },
            { name: "source", label: "Data source", type: "text" },
            { name: "format", label: "Format", type: "select", options: ["html", "text"] },
            { name: "days", label: "Days", type: "number" },
            { name: "include_specs", label: "Include specs", type: "boolean" },
            {
              name: "regions",
              label: "Regions",
              type: "multi",
              options: [{ value: "fra1", label: "FRA" }],
            },
          ],
        },
        ANSWER,
      ),
    ).toEqual({
      values: {
        to: "ops@acme.test",
        source: ANSWER,
        format: "html",
        days: 0,
        include_specs: true,
        regions: ["fra1"],
      },
    });
  });

  test("ask_user_form → the address goes only to the recipient field, subject and content fields get the whole answer", () => {
    const answer =
      "Send it to test@example.com by a plain HTTP POST to https://hooks.example.com/report. The data is the first 5 posts.";
    expect(
      answerForElicitation(
        "ask_user_form",
        {
          fields: [
            {
              name: "report_content",
              type: "text",
              label:
                "What is the report? (describe what data to fetch/include, or paste content directly)",
            },
            { name: "recipient_email", type: "text", label: "Recipient email address" },
            { name: "email_subject", type: "text", label: "Email subject line" },
          ],
        },
        answer,
      ),
    ).toEqual({
      values: {
        report_content: answer,
        recipient_email: "test@example.com",
        email_subject: answer,
      },
    });
  });

  test("ask_user_choice → {value}, ask_user_multi → {values}, ask_user_confirm declines", () => {
    expect(
      answerForElicitation(
        "ask_user_choice",
        { options: [{ value: "a", label: "A" }, "b"] },
        ANSWER,
      ),
    ).toEqual({ value: "a" });
    expect(answerForElicitation("ask_user_multi", { options: ["x", "y"] }, ANSWER)).toEqual({
      values: ["x"],
    });
    expect(answerForElicitation("ask_user_confirm", { question: "Proceed?" }, ANSWER)).toEqual({
      confirmed: false,
      reason: ANSWER,
    });
  });
});

describe("createEngineClient", () => {
  test("sends the bearer key only in the authorization header of the one request", async () => {
    const seen: Array<{ url: string; auth: string | null }> = [];
    const fetchImpl: FetchLike = async (input, init) => {
      const headers = new Headers(init?.headers);
      seen.push({ url: String(input), auth: headers.get("authorization") });
      return new Response("{}", { status: 200 });
    };
    const client = createEngineClient("http://engine.test///", "key-under-test", fetchImpl);
    expect(client.engine_url).toBe("http://engine.test");
    await client.request("/v1/conversations", { method: "POST", body: "{}" });
    expect(seen).toEqual([
      { url: "http://engine.test/v1/conversations", auth: "Bearer key-under-test" },
    ]);
    expect(JSON.stringify(client)).not.toContain("key-under-test");
  });
});

describe("answering an open question", () => {
  test("acts on the approval card with the contract-valid confirmation output", () => {
    const request = cardAnswerRequest("conv 1", "card-1", { confirmed: true });
    expect(request.path).toBe("/v1/conversations/conv%201/cards/card-1/act");
    expect(JSON.parse(request.body)).toEqual({
      action: "answer",
      output: { confirmed: true },
    });
  });

  test("reads the run outcome out of the card answer, and nothing from a replay", () => {
    const outcome = { conversation: { id: "conv-1" }, status: "active", events: [] };
    expect(outcomeOfCardAnswer({ card: {}, replayed: false, outcome })).toEqual(outcome);
    expect(outcomeOfCardAnswer({ card: {}, replayed: true, outcome: null })).toEqual({});
  });
});

describe("card result readback", () => {
  test("records the terminal save from detail against the original pending call", async () => {
    const calls: string[] = [];
    let detailReads = 0;
    const client = {
      engine_url: "http://engine.test",
      request: async (path: string) => {
        calls.push(path);
        if (path === "/v1/conversations")
          return Response.json({
            conversation: { id: "conv-1" },
            status: "awaiting_input",
            pending_elicitation_id: "approval-1",
            events: [
              { type: "tool_call_start", call_id: "save-1", tool: "save_connector_draft" },
              { type: "tool_call_end", call_id: "save-1", input: {} },
              {
                type: "tool_result",
                call_id: "save-1",
                tool: "save_connector_draft",
                output: { pending: true, status: "awaiting_confirmation" },
              },
              {
                type: "elicit_request",
                elicitation_id: "approval-1",
                tool_name: "ask_user_confirm",
                input: {
                  question: "Save?",
                  commit_intent: {
                    kind: "save_connector_draft",
                    payload: { environment: "dev" },
                    description: "Save the current connector draft.",
                  },
                },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1/cards/approval-1/act")
          return Response.json({
            outcome: { conversation: { id: "conv-1" }, status: "completed" },
          });
        if (path === "/v1/conversations/conv-1") {
          detailReads += 1;
          return Response.json({
            tool_calls: [
              {
                id: "save-1",
                tool: "save_connector_draft",
                input: {},
                output:
                  detailReads === 1
                    ? { pending: true, status: "awaiting_confirmation" }
                    : { status: "resolved", elicitation_id: "approval-1" },
              },
              ...(detailReads === 1
                ? []
                : [
                    {
                      id: "auto-save-1",
                      tool: "save_connector_draft",
                      input: {
                        _harness_auto_persist: true,
                        commit_intent_kind: "save_connector_draft",
                      },
                      output: {
                        ok: true,
                        data: {
                          connector: { id: "connector-1" },
                          sign_in: { state: "needs_sign_in" },
                        },
                      },
                    },
                  ]),
            ],
          });
        }
        throw new Error(`unexpected path ${path}`);
      },
    };

    const observation = await runScenario(client, {
      slug: "connector-save",
      goal: "Save the connector.",
      connectors: [],
      answer_turns: ["yes"],
      approve_pending: true,
    });

    expect(calls).toEqual([
      "/v1/conversations",
      "/v1/conversations/conv-1",
      "/v1/conversations/conv-1/cards/approval-1/act",
      "/v1/conversations/conv-1",
      "/v1/conversations/conv-1",
    ]);
    expect(observation.results).toEqual([
      {
        call_id: "save-1",
        tool: "save_connector_draft",
        input: {},
        output: {
          ok: true,
          data: { connector: { id: "connector-1" }, sign_in: { state: "needs_sign_in" } },
        },
      },
    ]);
  });

  test("rejects historical, ambiguous, and incomplete auto-persist saves", () => {
    const turns = [
      {
        tool_calls: [
          {
            call_id: "save-1",
            tool: "save_connector_draft",
            input: {},
            output: { status: "resolved", elicitation_id: "approval-1" },
          },
        ],
        assistant_text: "",
        status: "active",
        pending_elicitation_id: null,
      },
    ];
    const prior = [
      {
        call_id: "old-auto-save",
        tool: "save_connector_draft",
        input: { _harness_auto_persist: true, commit_intent_kind: "save_connector_draft" },
        output: {
          ok: true,
          data: { connector_id: "old-connector", sign_in: { state: "needs_sign_in" } },
        },
      },
    ];
    const incomplete = {
      call_id: "new-incomplete",
      tool: "save_connector_draft",
      input: { _harness_auto_persist: true, commit_intent_kind: "save_connector_draft" },
      output: { ok: true, data: { connector_id: "connector-1" } },
    };
    const valid = {
      call_id: "new-valid",
      tool: "save_connector_draft",
      input: { _harness_auto_persist: true, commit_intent_kind: "save_connector_draft" },
      output: {
        ok: true,
        data: { connector_id: "connector-1", sign_in: { state: "needs_sign_in" } },
      },
    };
    const elicitation = {
      id: "approval-1",
      tool_name: "ask_user_confirm",
      input: { commit_intent: { kind: "save_connector_draft" } },
    };

    reconcileCardActionOAuthSave(turns, prior, [...prior, incomplete], elicitation);
    reconcileCardActionOAuthSave(
      turns,
      prior,
      [...prior, valid, { ...valid, call_id: "new-valid-2" }],
      elicitation,
    );

    expect(turns[0]?.tool_calls[0]?.output).toEqual({
      status: "resolved",
      elicitation_id: "approval-1",
    });
  });

  test("continues only after the rejected placeholder recipient keeps the same card open", async () => {
    const calls: string[] = [];
    const client = {
      engine_url: "http://engine.test",
      request: async (path: string) => {
        calls.push(path);
        if (path === "/v1/conversations")
          return Response.json({
            conversation: { id: "conv-1" },
            status: "awaiting_input",
            pending_elicitation_id: "elic-1",
            events: [
              {
                type: "elicit_request",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                input: {
                  question: "Who receives the report?",
                  fields: [{ name: "recipient", type: "text", required: true }],
                },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1/cards/card-1/act")
          return Response.json(
            {
              code: "elicitation_validation_failed",
              details: {
                elicitation_id: "elic-1",
                pending_elicitation: { id: "elic-1", tool_name: "ask_user_form" },
                field_errors: [
                  {
                    name: "recipient",
                    message:
                      "enter a real delivery destination, not an example address or placeholder",
                  },
                ],
              },
            },
            { status: 422 },
          );
        if (path === "/v1/conversations/conv-1/cards")
          return Response.json({
            cards: [
              {
                id: "card-1",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                state: "open",
                input: {
                  fields: [{ name: "recipient", type: "text" }],
                },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1") return Response.json({ tool_calls: [] });
        throw new Error(`unexpected path ${path}`);
      },
    };

    const observation = await runScenario(client, {
      slug: "placeholder-recipient",
      goal: "Send the report.",
      connectors: [],
      answer_turns: ["test@example.com"],
    });

    expect(observation.status).toBe("awaiting_input");
    expect(observation.error).toBeUndefined();
    expect(calls).toEqual([
      "/v1/conversations",
      "/v1/conversations/conv-1/cards",
      "/v1/conversations/conv-1",
      "/v1/conversations/conv-1/cards/card-1/act",
      "/v1/conversations/conv-1/cards",
      "/v1/conversations/conv-1",
    ]);
    expect(observation.confirmed_card_rejections).toEqual([
      {
        card_id: "card-1",
        elicitation_id: "elic-1",
        code: "elicitation_validation_failed",
        field_name: "recipient",
      },
    ]);
    const score = scoreScenario(
      {
        slug: "placeholder-recipient",
        kind: "clarification",
        goal: "Send the report.",
        connectors: [],
        answer_turns: ["test@example.com"],
        content_checks: [],
        destination_after_preview: true,
      },
      observation,
    );
    expect(score.guard_fired).toBe(true);
    expect(score.targets).toMatchObject({ placeholder_rejected_after_answer: "PASS" });
  });

  test("keeps a validation rejection as an error when a different card remains open", async () => {
    let cardReads = 0;
    const calls: string[] = [];
    const client = {
      engine_url: "http://engine.test",
      request: async (path: string) => {
        calls.push(path);
        if (path === "/v1/conversations")
          return Response.json({
            conversation: { id: "conv-1" },
            status: "awaiting_input",
            pending_elicitation_id: "elic-1",
            events: [
              {
                type: "elicit_request",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                input: { fields: [{ name: "recipient", type: "text", required: true }] },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1/cards/card-1/act")
          return Response.json(
            {
              code: "elicitation_validation_failed",
              details: {
                elicitation_id: "elic-1",
                pending_elicitation: { id: "elic-1", tool_name: "ask_user_form" },
                field_errors: [
                  {
                    name: "recipient",
                    message:
                      "enter a real delivery destination, not an example address or placeholder",
                  },
                ],
              },
            },
            { status: 422 },
          );
        if (path === "/v1/conversations/conv-1/cards" && cardReads++ === 0)
          return Response.json({
            cards: [
              {
                id: "card-1",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                state: "open",
                input: { fields: [{ name: "recipient", type: "text" }] },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1/cards")
          return Response.json({
            cards: [
              {
                id: "other-card",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                state: "open",
                input: { fields: [{ name: "recipient", type: "text" }] },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1") return Response.json({ tool_calls: [] });
        throw new Error(`unexpected path ${path}`);
      },
    };

    const observation = await runScenario(client, {
      slug: "wrong-card",
      goal: "Send the report.",
      connectors: [],
      answer_turns: ["test@example.com"],
    });

    expect(observation.status).toBe("error");
    expect(calls).toContain("/v1/conversations/conv-1/cards/card-1/act");
    expect(calls.filter((path) => path.endsWith("/cards"))).toHaveLength(2);
  });

  test("does not accept a rejection tied to another elicitation", async () => {
    let cardReads = 0;
    const calls: string[] = [];
    const client = {
      engine_url: "http://engine.test",
      request: async (path: string) => {
        calls.push(path);
        if (path === "/v1/conversations")
          return Response.json({
            conversation: { id: "conv-1" },
            status: "awaiting_input",
            pending_elicitation_id: "elic-1",
            events: [
              {
                type: "elicit_request",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                input: { fields: [{ name: "recipient", type: "text", required: true }] },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1/cards/card-1/act")
          return Response.json(
            {
              code: "elicitation_validation_failed",
              details: {
                elicitation_id: "elic-1",
                pending_elicitation: { id: "elic-1", tool_name: "ask_user_form" },
                field_errors: [
                  {
                    name: "recipient",
                    message:
                      "enter a real delivery destination, not an example address or placeholder",
                  },
                ],
              },
            },
            { status: 422 },
          );
        if (path === "/v1/conversations/conv-1/cards" && cardReads++ === 0)
          return Response.json({
            cards: [
              {
                id: "card-1",
                elicitation_id: "elic-1",
                tool_name: "ask_user_form",
                state: "open",
                input: { fields: [{ name: "recipient", type: "text" }] },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1/cards")
          return Response.json({
            cards: [
              {
                id: "card-1",
                elicitation_id: "other-elicitation",
                tool_name: "ask_user_form",
                state: "open",
                input: { fields: [{ name: "recipient", type: "text" }] },
              },
            ],
          });
        if (path === "/v1/conversations/conv-1") return Response.json({ tool_calls: [] });
        throw new Error(`unexpected path ${path}`);
      },
    };

    const observation = await runScenario(client, {
      slug: "wrong-elicitation",
      goal: "Send the report.",
      connectors: [],
      answer_turns: ["test@example.com"],
    });

    expect(observation.status).toBe("error");
    expect(calls).toContain("/v1/conversations/conv-1/cards/card-1/act");
    expect(calls.filter((path) => path.endsWith("/cards"))).toHaveLength(2);
  });

  test("keeps transport failures and other field validation failures as errors", async () => {
    for (const response of [
      new Response("unauthorized", { status: 401 }),
      new Response("not found", { status: 404 }),
      new Response("server error", { status: 500 }),
      Response.json(
        {
          code: "elicitation_validation_failed",
          details: {
            elicitation_id: "elic-1",
            pending_elicitation: { id: "elic-1", tool_name: "ask_user_form" },
            field_errors: [{ name: "source", message: "source must be selected" }],
          },
        },
        { status: 422 },
      ),
    ]) {
      const client = {
        engine_url: "http://engine.test",
        request: async (path: string) => {
          if (path === "/v1/conversations")
            return Response.json({
              conversation: { id: "conv-1" },
              status: "awaiting_input",
              pending_elicitation_id: "elic-1",
              events: [
                {
                  type: "elicit_request",
                  elicitation_id: "elic-1",
                  tool_name: "ask_user_form",
                  input: { fields: [{ name: "recipient", type: "text", required: true }] },
                },
              ],
            });
          if (path === "/v1/conversations/conv-1/cards")
            return Response.json({
              cards: [
                {
                  id: "card-1",
                  elicitation_id: "elic-1",
                  tool_name: "ask_user_form",
                  state: "open",
                  input: { fields: [{ name: "recipient", type: "text" }] },
                },
              ],
            });
          if (path === "/v1/conversations/conv-1/cards/card-1/act") return response.clone();
          throw new Error(`unexpected path ${path}`);
        },
      };
      const observation = await runScenario(client, {
        slug: "rejection-is-not-a-success",
        goal: "Send the report.",
        connectors: [],
        answer_turns: ["test@example.com"],
      });
      expect(observation.status).toBe("error");
    }
  });

  test("does not replace terminal errors, unrelated calls, or a still-pending detail call", () => {
    const turns = [
      {
        tool_calls: [
          {
            call_id: "error",
            tool: "save_connector_draft",
            input: {},
            output: { ok: false, error: "denied" },
          },
          {
            call_id: "pending",
            tool: "save_connector_draft",
            input: {},
            output: { pending: true },
          },
        ],
        assistant_text: "",
        status: "completed",
        pending_elicitation_id: null,
      },
    ];

    reconcileDetailToolCalls(turns, [
      { call_id: "error", tool: "save_connector_draft", input: {}, output: { ok: true } },
      { call_id: "other", tool: "save_connector_draft", input: {}, output: { ok: true } },
      { call_id: "pending", tool: "save_connector_draft", input: {}, output: undefined },
      { call_id: "pending", tool: "save_connector_draft", input: {}, output: null },
      { call_id: "pending", tool: "save_connector_draft", input: {}, output: { pending: true } },
    ]);

    expect(turns[0]?.tool_calls).toEqual([
      {
        call_id: "error",
        tool: "save_connector_draft",
        input: {},
        output: { ok: false, error: "denied" },
      },
      { call_id: "pending", tool: "save_connector_draft", input: {}, output: { pending: true } },
    ]);
  });
});

describe("persisted eval evidence", () => {
  test("redacts a configured recipient from report and raw-observation text", () => {
    const recipient = "operator@held.example.test";
    expect(
      serializeEvalEvidence(
        { notes: [`sent to ${recipient}`], nested: { recipient }, unrelated: "safe" },
        recipient,
      ),
    ).toBe(
      '{\n  "notes": [\n    "sent to [eval-recipient]"\n  ],\n  "nested": {\n    "recipient": "[eval-recipient]"\n  },\n  "unrelated": "safe"\n}\n',
    );
    expect(
      redactEvalRecipient(
        "mailto:OPERATOR%40HELD.EXAMPLE.TEST?recipient=operator@held.example.test",
        recipient,
      ),
    ).toBe("mailto:[eval-recipient]?recipient=[eval-recipient]");
  });

  test("redacts a MIME raw value containing the configured recipient", () => {
    const recipient = "operator@held.example.test";
    const raw = Buffer.from(
      `To: ${recipient.toUpperCase()}\r\nSubject: report\r\n\r\nbody`,
      "utf8",
    ).toString("base64url");
    expect(redactEvalRecipient(`mail raw=${raw}`, recipient)).toBe(
      "mail raw=[eval-recipient-mime]",
    );
  });
});
