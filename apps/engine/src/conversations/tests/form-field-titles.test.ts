import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FIELD_WORDS } from "@shared/i18n/field-titles.ts";
import { eq } from "drizzle-orm";
import { tenants } from "../../db/schema/index.ts";
import { createElicitation } from "../elicitations.ts";
import { createConversation } from "../service/index.ts";
import { type ConversationTestCtx, createConversationTestCtx } from "./setup.ts";

let ctx: ConversationTestCtx;

beforeAll(async () => {
  ctx = await createConversationTestCtx("form_field_titles");
});

afterAll(async () => {
  await ctx.cleanup();
});

async function askForm(language: "de" | "en") {
  await ctx.testDb.db.update(tenants).set({ language }).where(eq(tenants.id, ctx.tenant_id));
  const created = await createConversation(
    { tenant_id: ctx.tenant_id, actor_id: ctx.user_id },
    ctx.testDb.db,
  );
  const opened = await createElicitation(
    {
      tenant_id: ctx.tenant_id,
      conversation_id: created.conversation.id,
      tool_call_id: null,
      tool_name: "ask_user_form",
      summary: "Where should the report go?",
      input: {
        question: "Where should the report go?",
        fields: [
          { name: "recipient_email", label: "recipient_email", type: "text", required: true },
          { name: "reportDate", label: "reportDate", type: "text" },
          { name: "site", label: "Website", type: "text" },
        ],
      },
      actor_id: ctx.user_id,
    },
    ctx.testDb.db,
  );
  if (!opened.ok) throw new Error(opened.reason);
  return (opened.elicitation.input as { fields: { label: string }[] }).fields.map(
    (field) => field.label,
  );
}

describe("a form the agent asks", () => {
  test("carries field titles in the workspace language, never raw keys", async () => {
    const words = FIELD_WORDS.de;
    expect(await askForm("de")).toEqual([
      `${words.recipient}-${words.email}`,
      `${words.report}-${words.date}`,
      "Website",
    ]);
    expect(await askForm("en")).toEqual(["Recipient email", "Report date", "Website"]);
  });
});
