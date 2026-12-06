import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { conversationMessages, conversationToolCalls } from "../../db/schema/index.ts";
import { getMockProvider } from "../../llm/mock-provider.ts";
import { createJourneyCtx, JOURNEY_HOOK_TIMEOUT, type JourneyCtx, journeyFetch } from "./setup.ts";

let ctx: JourneyCtx;

beforeAll(async () => {
  ctx = await createJourneyCtx("api-key-secret-once");
}, JOURNEY_HOOK_TIMEOUT);

afterAll(async () => {
  if (ctx?.cleanup) await ctx.cleanup();
}, JOURNEY_HOOK_TIMEOUT);

interface TurnBody {
  status: string;
  pending_elicitation_id?: string;
  events?: Array<{ type: string; data_type?: string; payload?: Record<string, unknown> }>;
}

describe("a key created in the chat reaches the person once and never the model (F015, F016)", () => {
  test("the approved key arrives as a secret-once card and the model only learns that it was shown", async () => {
    const created = await journeyFetch(ctx, "/v1/conversations", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const conversationId = ((await created.json()) as { conversation: { id: string } }).conversation
      .id;
    getMockProvider().setConversePlan(conversationId, [
      {
        tool: "ask_user_confirm",
        args: {
          question: "Soll ich den API-Key „claude-desktop“ erstellen?",
          kind: "generic",
          commit_intent: {
            kind: "create_api_key",
            description: "Create the API key claude-desktop",
            payload: { name: "claude-desktop" },
          },
        },
      },
      { text: "Der Key ist erstellt." },
    ]);
    const turn = await journeyFetch(ctx, `/v1/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({ message: "Ja, erstelle mir einen API-Key für Claude Desktop" }),
    });
    const asked = (await turn.json()) as TurnBody;
    expect(asked.status).toBe("awaiting_input");
    expect(asked.pending_elicitation_id).toBeTruthy();

    getMockProvider().setConversePlan(conversationId, [
      { text: "Der Key wird dir einmal angezeigt." },
    ]);
    const approved = await journeyFetch(
      ctx,
      `/v1/conversations/${conversationId}/elicitations/${asked.pending_elicitation_id}/respond`,
      { method: "POST", body: JSON.stringify({ output: { confirmed: true } }) },
    );
    expect(approved.status).toBe(200);
    const outcome = (await approved.json()) as TurnBody;
    const secret = (outcome.events ?? []).find(
      (event) => event.type === "data_part" && event.data_type === "secret_once",
    );
    const value = String(secret?.payload?.value ?? "");
    expect(value.startsWith("wf_live_")).toBe(true);
    expect(secret?.payload?.label).toBe("claude-desktop");

    const calls = await ctx.db
      .select({ tool: conversationToolCalls.tool, output: conversationToolCalls.output })
      .from(conversationToolCalls)
      .where(eq(conversationToolCalls.conversation_id, conversationId));
    const messages = await ctx.db
      .select({ content: conversationMessages.content })
      .from(conversationMessages)
      .where(eq(conversationMessages.conversation_id, conversationId));
    const modelVisible = JSON.stringify({ calls, messages });
    expect(modelVisible).not.toContain(value);
    expect(modelVisible).toContain("secret_shown_once");

    const replayed = JSON.stringify(
      await (await journeyFetch(ctx, `/v1/conversations/${conversationId}`)).json(),
    );
    expect(replayed).not.toContain(value);
  });
});
