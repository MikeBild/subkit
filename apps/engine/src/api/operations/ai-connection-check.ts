import { z } from "@hono/zod-openapi";
import {
  AI_CONNECTION_CHECK_CODES,
  AI_SELECTION_CHECK_STATES,
  type AiConnectionProbeFailed,
} from "../../llm/index.ts";
import { ErrorSchema } from "../common-schemas.ts";
import { reject } from "./index.ts";

const CheckCode = z
  .enum(AI_CONNECTION_CHECK_CODES)
  .describe(
    "Why the model did not answer: key_rejected, quota_exhausted (no credit or quota left), model_not_found, timeout or model_refused for every other refusal.",
  );
const Reason = z
  .string()
  .max(300)
  .describe("The provider's own reason, redacted and at most 300 characters.");
const SuggestedModel = z
  .string()
  .describe("A smaller model of the same connection that answered the same check.");
const TermsUrl = z
  .url()
  .describe("Terms of the suggested model when they differ, for example for a free variant.");

export const AiConnectionCheckFailedSchema = ErrorSchema.extend({
  code: CheckCode,
  details: z.object({
    reason: Reason,
    suggested_model: SuggestedModel.optional(),
    suggested_model_terms_url: TermsUrl.optional(),
  }),
}).openapi("AiConnectionCheckFailed");

export const AiSelectionCheckSchema = z
  .object({
    status: z
      .enum(AI_SELECTION_CHECK_STATES)
      .describe(
        "none — no check for the current model; pending — the check is still running after 20 seconds; passed; failed",
      ),
    connection_id: z.uuid().nullable(),
    model: z.string().nullable(),
    code: CheckCode.optional(),
    reason: Reason.optional(),
    suggested_model: SuggestedModel.optional(),
    suggested_model_terms_url: TermsUrl.optional(),
    checked_at: z.string().nullable(),
  })
  .openapi("AiSelectionCheck");

export const CHECK_FAILURE_422 = {
  description:
    "The model did not answer the check. The code names why, details.reason carries the provider's reason and details.suggested_model a smaller model of the same connection that answered.",
  schema: z.union([AiConnectionCheckFailedSchema, ErrorSchema]),
};

export function checkFailureDetails(check: {
  reason: string;
  suggested_model?: string;
  suggested_model_terms_url?: string;
}) {
  return {
    reason: check.reason,
    ...(check.suggested_model ? { suggested_model: check.suggested_model } : {}),
    ...(check.suggested_model_terms_url
      ? { suggested_model_terms_url: check.suggested_model_terms_url }
      : {}),
  };
}

export function rejectCheckFailure(error: AiConnectionProbeFailed) {
  if (!error.check)
    return reject.unprocessable(error.message, undefined, "ai_connection_model_refused");
  return reject.unprocessable(error.message, checkFailureDetails(error.check), error.check.code);
}
