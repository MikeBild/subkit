import { z } from "@hono/zod-openapi";
import { prefillSupportReport, SUPPORT_REPORT_KIND } from "../cards/support.ts";
import { supportRelayReadiness } from "../cards/support-relay.ts";
import { pauseForUserInput } from "./ask-user/common.ts";
import type { ConversationTool, ToolResult } from "./index.ts";

const inputSchema = z
  .object({
    problem: z
      .string()
      .min(1)
      .max(2000)
      .describe(
        "The problem in one or two sentences, in the person's language, written from what went wrong in this conversation. The person can edit it before sending.",
      ),
    error_code: z
      .string()
      .max(120)
      .optional()
      .describe("The error code the person or the last turn ran into, when one is known."),
    run_id: z.string().uuid().optional().describe("The run that failed, when there is one."),
    workflow_id: z.string().uuid().optional().describe("The workflow involved, when there is one."),
    agent_id: z.string().max(120).optional().describe("The agent involved, when there is one."),
  })
  .openapi("ReportProblemInput");

export const reportProblemTool: ConversationTool = {
  name: "report_problem",
  description:
    "Prepare a support request card for the person. Nothing is sent: the card shows the problem, the conversation context and redacted diagnostics, and the person sends it with one click or dismisses it. Use when the person says something does not work, asks for support, or a turn, run or card failed and they want help.",
  inputSchema,
  category: "tenant_read",
  chat_only: true,
  use_case:
    "Use when the person reports that something is broken or asks to contact support. The card carries the conversation and turn ids, the last error code and the run, workflow or agent id.",
  important_notes: [
    "This tool only prepares the card; the person decides whether to send it. Do not claim the request was sent.",
    "Write `problem` from the conversation in the person's language; keep secrets, passwords and personal data out of it.",
    "One support card at a time: a new question replaces an open card.",
  ],
  example_input: {
    problem: "The “Weekly report” run stops with a timeout at the CRM.",
    error_code: "connector_timeout",
  },
  async execute(ctx, rawArgs): Promise<ToolResult> {
    const args = inputSchema.parse(rawArgs);
    const report = await prefillSupportReport(
      ctx.db,
      { tenant_id: ctx.tenant_id, conversation_id: ctx.conversation_id },
      args,
    );
    const relay = await supportRelayReadiness(ctx.db, ctx.tenant_id);
    return pauseForUserInput(ctx, {
      tool_name: "ask_user_confirm",
      summary: report.problem,
      input: {
        kind: SUPPORT_REPORT_KIND,
        question: report.problem,
        report,
        ...(relay ? { relay } : {}),
      },
    });
  },
};
