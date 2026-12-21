import type { Catalog } from "./catalog.ts";

/** Label that marks a found-by-qa issue whose closure only corrected the journey driver. */
export const DRIVER_ONLY_LABEL = "retest:driver-only";

const COMMIT = /^[a-f0-9]{40}$/;

export type RetestPurpose =
  | { readonly kind: "product-fix"; readonly fixCommit: string }
  | { readonly kind: "driver-only" }
  | { readonly kind: "unknown-fix" };

export interface DesktopRelease {
  readonly tag: string;
  readonly commit: string;
  /** The release carries the signed macOS build (latest-mac.yml and the arm64 DMG). */
  readonly signed: boolean;
  /** Whether the release commit contains the fix commit; undefined when not checked. */
  readonly containsFix?: boolean;
}

export type MissingPrerequisite = "fix-identity" | "signed-release" | "signed-release-with-fix";

export type DesktopRetestDecision =
  | {
      readonly kind: "selected";
      readonly basis: "contains-fix" | "driver-only";
      readonly tag: string;
      readonly commit: string;
      readonly driverCommit: string;
      readonly fixCommit?: string;
    }
  | {
      readonly kind: "missing";
      readonly prerequisite: MissingPrerequisite;
      readonly message: string;
      readonly driverCommit: string;
      readonly fixCommit?: string;
    };

/** A case is a Desktop case when a macOS suite of the catalog runs it. */
export const isDesktopCase = (catalog: Catalog, id: string): boolean =>
  Object.values(catalog.suites).some(
    (suite) => suite.platform === "macos-arm64" && suite.cases.includes(id),
  );

export function retestPurpose(issue: {
  readonly labels: readonly string[];
  readonly fixCommit?: string | undefined;
}): RetestPurpose {
  if (issue.labels.includes(DRIVER_ONLY_LABEL)) return { kind: "driver-only" };
  if (issue.fixCommit && COMMIT.test(issue.fixCommit))
    return { kind: "product-fix", fixCommit: issue.fixCommit };
  return { kind: "unknown-fix" };
}

/**
 * Chooses the signed Desktop product for an issue-close retest. Releases are ordered newest first.
 * A product fix needs a signed release that contains the fix commit; only an explicit driver-only
 * retest may use the latest signed release regardless of its content.
 */
export function desktopRetestSubject(input: {
  readonly driverCommit: string;
  readonly purpose: RetestPurpose;
  readonly releases: readonly DesktopRelease[];
}): DesktopRetestDecision {
  const { driverCommit, purpose } = input;
  const signed = input.releases.filter((release) => release.signed);
  const missing = (
    prerequisite: MissingPrerequisite,
    message: string,
    fixCommit?: string,
  ): DesktopRetestDecision => ({
    kind: "missing",
    prerequisite,
    message,
    driverCommit,
    ...(fixCommit ? { fixCommit } : {}),
  });
  if (purpose.kind === "unknown-fix")
    return missing(
      "fix-identity",
      `the issue names no fix commit; close it through the merged fix, or label it ${DRIVER_ONLY_LABEL} when only the journey driver changed`,
    );
  const latest = signed[0];
  if (!latest)
    return missing(
      "signed-release",
      "no published release carries a signed macOS Desktop build",
      purpose.kind === "product-fix" ? purpose.fixCommit : undefined,
    );
  if (purpose.kind === "driver-only")
    return {
      kind: "selected",
      basis: "driver-only",
      tag: latest.tag,
      commit: latest.commit,
      driverCommit,
    };
  const containing = signed.find((release) => release.containsFix === true);
  if (!containing)
    return missing(
      "signed-release-with-fix",
      `no signed Desktop release contains fix ${purpose.fixCommit} yet (latest signed: ${latest.tag} at ${latest.commit}); publish a Desktop release with the fix and retest`,
      purpose.fixCommit,
    );
  return {
    kind: "selected",
    basis: "contains-fix",
    tag: containing.tag,
    commit: containing.commit,
    driverCommit,
    fixCommit: purpose.fixCommit,
  };
}
