import { describe, expect, test } from "bun:test";
import { runScenario } from "../live-authoring.ts";
import { scoreScenario } from "../live-report.ts";

describe("rejected destination card readback", () => {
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
});
