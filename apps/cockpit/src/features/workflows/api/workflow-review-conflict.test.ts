import { expect, test } from "bun:test";
import { ApiError } from "@/api/client";
import { workflowReviewFailure } from "@/features/workflows/api/workflow-review";

test("only a review that really changed asks the person to check again", () => {
  expect(
    workflowReviewFailure(new ApiError(409, { code: "workflow_review_stale" }, null), true),
  ).toBe("stale");
});

test("a refusal that another review cannot fix is not shown as a concurrent change", () => {
  for (const code of [
    "review_elicitation_unavailable",
    "workflow_review_authority_unavailable",
    "workflow_review_actions_invalid",
    "invalid_definition",
    "workflow_review_save_failed",
  ]) {
    expect(workflowReviewFailure(new ApiError(409, { code }, null), false), code).not.toBe("stale");
    expect(workflowReviewFailure(new ApiError(409, { code }, null), true), code).not.toBe("stale");
  }
});
