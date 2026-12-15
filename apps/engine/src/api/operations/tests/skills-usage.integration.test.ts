import { afterAll, beforeAll, expect, test } from "bun:test";
import { recordConversationSkillLoaded } from "../../../audit/recorders/conversation.ts";
import { createHttpTestServer, type HttpTestServer } from "../../../http/tests/setup.ts";
import { createSkill } from "../../../skills/service.ts";
import { now } from "../../../utils/clock.ts";

let ctx: HttpTestServer;
beforeAll(async () => {
  ctx = await createHttpTestServer("skills_usage_http");
});
afterAll(async () => {
  await ctx?.cleanup();
});

test("Skills summary HTTP response exposes recorded explicit loads and repeat loads", async () => {
  const skill = await createSkill(
    { tenant_id: ctx.tenantId, input: { scope: "global", title: "Usage HTTP", body: "Usage" } },
    ctx.db,
  );
  for (const already_loaded of [false, true]) {
    await recordConversationSkillLoaded({
      tenant_id: ctx.tenantId,
      actor_type: "system",
      actor_id: null,
      conversation_id: "usage-test-chat",
      skill_id: skill.id,
      skill_slug: "usage-http",
      skill_title: skill.title,
      already_loaded,
      executor: ctx.db,
    });
  }
  const response = await fetch(`${ctx.baseUrl}/v1/skills?view=summary&q=Usage%20HTTP`, {
    headers: { authorization: `Bearer ${ctx.apiKey}` },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    total: 1,
    items: [
      {
        id: skill.id,
        usage_daily: [{ date: new Date(now()).toISOString().slice(0, 10), count: 2 }],
      },
    ],
  });
  const denied = await fetch(`${ctx.baseUrl}/v1/skills?view=summary`);
  expect(denied.status).toBe(401);
});
