import { z } from "@hono/zod-openapi";
import { isSafeRegex, SAFE_REGEX_REMEDY } from "../../../utils/safe-regex.ts";
import { hasCurrentWorkflowPreview } from "../../core/authoring-summary.ts";
import type { ConversationTool, ToolResult } from "../index.ts";
import { destinationsBlockingPreview } from "../preview-destinations.ts";
import { pauseForUserInput } from "./common.ts";
import { destinationQuestionBeforePreview } from "./destination-first.ts";

const inputSchema = z
  .object({
    question: z.string().min(1),
    placeholder: z.string().optional(),
    multiline: z.boolean().optional(),
    validation_regex: z
      .string()
      .refine(isSafeRegex, { message: `regex_unsafe: ${SAFE_REGEX_REMEDY}` })
      .optional(),
    default: z.string().optional(),
  })
  .openapi("AskUserTextInput");

export const askUserTextTool: ConversationTool = {
  name: "ask_user_text",
  description:
    "Ask the user to type a free-form answer. The client renders a text input (multiline optional); the submitted string resumes the loop. Pre-fill a known or likely value via `default` so the user confirms instead of retyping. Ask only for a real blocker (a missing secret or login, or a missing destination after the preview); fill other inputs with stated defaults. When several blockers are missing, prefer one ask_user_form with a field each; otherwise ask for all of them in this one call and name each one in the question.",
  inputSchema,
  category: "draft_write" as const,
  async execute(ctx, rawArgs): Promise<ToolResult> {
    const args = inputSchema.parse(rawArgs);
    const askedTooEarly = destinationQuestionBeforePreview({
      tool: "ask_user_text",
      input: args,
      userMessage: ctx.recentUserMessage,
      previewed: hasCurrentWorkflowPreview(ctx.getDraft()),
      previewBlocked: destinationsBlockingPreview(ctx.getDraft().workflow, null).length > 0,
    });
    if (askedTooEarly) return askedTooEarly;
    return pauseForUserInput(ctx, {
      tool_name: "ask_user_text",
      summary: args.question,
      input: args,
    });
  },
};
