import type { ClosableIssues } from "../adapters/github.ts";
import {
  LOST_VERDICT_MARKER,
  listedSuites,
  lostVerdictBody,
  lostVerdictTitle,
  type VerdictState,
} from "../core/lost-verdicts.ts";

/**
 * Not `found-by-qa`: closing an issue with that label retests its journey, and this one names many.
 */
export const LOST_VERDICT_LABEL = "journeys-without-verdict";

export type LostVerdictIssue =
  | { readonly kind: "none" }
  | {
      readonly kind: "opened" | "reopened" | "updated" | "closed";
      readonly number: number;
    };

/** Brings the one collected issue in line with the suites that have no verdict. */
export async function publishLostVerdicts(
  github: ClosableIssues,
  state: VerdictState,
): Promise<LostVerdictIssue> {
  const issues = (await github.issuesWithLabel(LOST_VERDICT_LABEL)).filter((issue) =>
    issue.body.includes(LOST_VERDICT_MARKER),
  );
  const existing = issues.find((issue) => issue.state === "open") ?? issues[0];
  if (listedSuites(state).length === 0) {
    if (existing?.state !== "open") return { kind: "none" };
    await github.comment(
      existing.number,
      `Every listed suite has a verdict again or no longer runs ([workflow run](${state.runUrl})).`,
    );
    await github.close(existing.number);
    return { kind: "closed", number: existing.number };
  }
  const body = lostVerdictBody(state);
  if (!existing)
    return {
      kind: "opened",
      number: await github.createIssue(lostVerdictTitle, body, [LOST_VERDICT_LABEL]),
    };
  await github.editIssueBody(existing.number, body);
  if (existing.state === "open") return { kind: "updated", number: existing.number };
  await github.reopen(existing.number);
  return { kind: "reopened", number: existing.number };
}
