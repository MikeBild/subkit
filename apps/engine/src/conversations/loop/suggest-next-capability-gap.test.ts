import { describe, expect, test } from "bun:test";
import type { TurnEvent } from "../types.ts";
import { buildNextSuggestionFrame } from "./suggest-next-emitter.ts";

function cannotHelpEvents(data: Record<string, unknown>): TurnEvent[] {
  return [
    {
      type: "tool_result",
      call_id: "c1",
      tool: "cannot_help",
      output: { ok: true, data },
    } as TurnEvent,
  ];
}

describe("capability-gap next-suggestion", () => {
  test("never offers the assistant's own advice as the person's next message", async () => {
    const advice =
      "With a screenshot of the buy box I can check the offer; you can black out personal details.";
    const frame = (await buildNextSuggestionFrame({
      tenant_id: "t",
      conversation_id: "c",
      events: cannotHelpEvents({
        abstained: true,
        missing_capability: "connector.stripe",
        suggest_alternative: advice,
      }),
    })) as Extract<TurnEvent, { type: "next_suggestion" }>;
    expect(frame).toMatchObject({
      type: "next_suggestion",
      reason: "capability-gap",
      suggestion: "Set up a connector for stripe",
    });
    expect(frame.suggestion).not.toBe(advice);
  });

  test("an abstention with only advice falls through to the normal path", async () => {
    const frame = (await buildNextSuggestionFrame({
      tenant_id: "t",
      conversation_id: "c",
      events: cannotHelpEvents({
        abstained: true,
        suggest_alternative: "Send me a screenshot of the offer and I can check it.",
      }),
    })) as Extract<TurnEvent, { type: "next_suggestion" }>;
    expect(frame.reason).not.toBe("capability-gap");
    expect(frame.suggestion).not.toBe("Send me a screenshot of the offer and I can check it.");
  });

  test("derives a prompt from the missing_capability slug when no alternative given", async () => {
    const frame = await buildNextSuggestionFrame({
      tenant_id: "t",
      conversation_id: "c",
      events: cannotHelpEvents({ abstained: true, missing_capability: "connector.stripe.refunds" }),
    });
    expect(frame).toMatchObject({
      type: "next_suggestion",
      reason: "capability-gap",
      suggestion: "Set up a connector for stripe refunds",
    });
  });

  test("respects client suppression (falls through to the normal path)", async () => {
    const frame = (await buildNextSuggestionFrame({
      tenant_id: "t",
      conversation_id: "c",
      client_suppress: true,
      events: cannotHelpEvents({ abstained: true, missing_capability: "connector.stripe" }),
    })) as Extract<TurnEvent, { type: "next_suggestion" }>;
    expect(frame.reason).not.toBe("capability-gap");
  });

  test("no cannot_help → not a capability-gap suggestion", async () => {
    const frame = (await buildNextSuggestionFrame({
      tenant_id: "t",
      conversation_id: "c",
      events: [{ type: "text_delta", text: "hi" } as TurnEvent],
    })) as Extract<TurnEvent, { type: "next_suggestion" }>;
    expect(frame.reason).not.toBe("capability-gap");
  });

  test("never offers storing a secret as the alternative", async () => {
    const frame = (await buildNextSuggestionFrame({
      tenant_id: "t",
      conversation_id: "c",
      events: cannotHelpEvents({
        abstained: true,
        suggest_alternative: "Notiere alternative Zugangsdaten",
      }),
    })) as Extract<TurnEvent, { type: "next_suggestion" }>;
    expect(frame.reason).not.toBe("capability-gap");
    expect(frame.suggestion).not.toBe("Notiere alternative Zugangsdaten");
  });
});
