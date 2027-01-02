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

/** A checkout without installed dependencies runs in its own worktree, so the install reaches no other suite. */
export function isolateSource(plan: SourcePlan, head: string, installed: boolean): SourcePlan {
  return plan.kind === "checkout" && !installed ? { kind: "worktree", commit: head } : plan;
}

export type DatabasePlan =
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "container"; readonly image: string }
  | { readonly kind: "missing"; readonly reason: string };

/** Use PostgreSQL in DATABASE_URL, else the release's own PostgreSQL image in a disposable container. */
export function planDatabase(
  url: string | undefined,
  compose: string,
  docker: boolean,
): DatabasePlan {
  if (url) return { kind: "external", url };
  if (!docker)
    return {
      kind: "missing",
      reason: "DATABASE_URL is not set and Docker is not available, so there is no PostgreSQL",
    };
  const image = compose.match(/^\s+image: (postgres:\S+@sha256:[0-9a-f]{64})$/m)?.[1];
  return image
    ? { kind: "container", image }
    : { kind: "missing", reason: "docker-compose.yml names no pinned PostgreSQL image" };
}

export interface Leftovers {
  readonly databases: readonly string[];
  readonly worktree: string | null;
  readonly container?: { readonly removeExit: number; readonly remaining: number };
}

/** Everything this suite created is gone, in the form of the runner's teardown receipt. */
export function teardownReceipt(left: Leftovers): Record<string, unknown> {
  const remaining_worktree = left.worktree;
  if (left.container)
    return {
      database: "container",
      compose_down_exit: left.container.removeExit,
      remaining_project_resources: left.container.remaining + (left.worktree ? 1 : 0),
      remaining_worktree,
    };
  return {
    database: "external",
    remaining_relations: left.databases.length + (left.worktree ? 1 : 0),
    remaining_databases: left.databases,
    remaining_worktree,
  };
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

/** The error a stopped step printed, without credentials in connection addresses. */
export function stopReason(step: string, exit: number | string | null, output: string): string {
  const lines = Bun.stripANSI(output)
    .split("\n")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const error = lines.find((entry) => /^(error|[A-Za-z]*Error)\b.*:/.test(entry)) ?? lines.at(-1);
  const detail = (error ?? "no output")
    .replace(/:\/\/[^@\s/]+@/g, "://<credentials>@")
    .slice(0, 400);
  return `${step} exited ${exit}: ${detail}`;
}

/** Exit 77 only when no journey reached a decisive verdict, so the runner reports blocked, not failed. */
export function exitCodeOf(cases: readonly Verdict[]): number {
  if (cases.every((row) => row.status === "blocked")) return 77;
  return 0;
}
