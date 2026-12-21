// Pure core of the desktop-engine-inprocess suite: where the subject's source comes from,
// how checks become a journey verdict and how verdicts become the suite receipt.

export const SUITE = "desktop-engine-inprocess";

export const JOURNEYS = [
  "desktop-chat-offers-browser-with-no-allowed-website",
  "desktop-chat-names-missing-macos-permissions",
  "desktop-chat-asks-to-allow-app-not-allowed-yet",
  "desktop-chat-names-personal-use-off",
] as const;

export type JourneyId = (typeof JOURNEYS)[number];

export type SourcePlan =
  | { readonly kind: "checkout" }
  | { readonly kind: "worktree"; readonly commit: string }
  | { readonly kind: "missing"; readonly reason: string };

export interface SubjectRelease {
  readonly subject?: unknown;
  readonly product_commit?: unknown;
}

const COMMIT = /^[0-9a-f]{40}$/;

/** Decide which source tree runs the journeys: the checkout for main, a worktree of the tagged commit for a release. */
export function planSource(release: SubjectRelease | null, head: string | null): SourcePlan {
  if (!head) return { kind: "missing", reason: "No git source checkout is available" };
  const commit = typeof release?.product_commit === "string" ? release.product_commit : "";
  if (!release || !commit)
    return { kind: "missing", reason: "The subject names no product commit (QA_RELEASE)" };
  if (!COMMIT.test(commit))
    return { kind: "missing", reason: `The subject commit is not a full commit id: ${commit}` };
  if (commit === head) return { kind: "checkout" };
  if (release.subject === "main")
    return {
      kind: "missing",
      reason: `The main subject was built from ${commit}, but the checkout is at ${head}`,
    };
  return { kind: "worktree", commit };
}

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly observed: string;
}

export type Verdict =
  | { readonly id: string; readonly status: "passed"; readonly observed: readonly string[] }
  | {
      readonly id: string;
      readonly status: "failed";
      readonly expected: string;
      readonly actual: string;
      readonly observed: readonly string[];
    }
  | { readonly id: string; readonly status: "blocked"; readonly actual: string };

const line = (check: Check): string => `${check.name}: ${check.observed}`;

/** A journey passes only when it made at least one check and every check held. */
export function judge(id: string, expected: string, checks: readonly Check[]): Verdict {
  const observed = checks.map(line);
  const broken = checks.filter((check) => !check.ok);
  if (checks.length === 0)
    return { id, status: "failed", expected, actual: "The journey made no observation", observed };
  if (broken.length === 0) return { id, status: "passed", observed };
  return { id, status: "failed", expected, actual: broken.map(line).join("; "), observed };
}

/** One verdict per journey; a journey the harness never judged is blocked with the given reason. */
export function receipt(
  ids: readonly string[],
  verdicts: readonly Verdict[],
  missingReason: string,
): { readonly suite: string; readonly cases: readonly Verdict[] } {
  const byId = new Map(verdicts.map((verdict) => [verdict.id, verdict]));
  return {
    suite: SUITE,
    cases: ids.map(
      (id): Verdict => byId.get(id) ?? { id, status: "blocked", actual: missingReason },
    ),
  };
}

/** Exit 77 only when no journey reached a decisive verdict, so the runner reports blocked, not failed. */
export function exitCodeOf(cases: readonly Verdict[]): number {
  if (cases.every((row) => row.status === "blocked")) return 77;
  return 0;
}
