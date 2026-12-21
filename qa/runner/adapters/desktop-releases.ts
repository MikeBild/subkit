import type { DesktopRelease, RetestPurpose } from "../core/desktop-retest.ts";
import { capture } from "./system.ts";

const SIGNED_ASSETS = ["latest-mac.yml", "subkit-desktop-mac-arm64.dmg"];
const RELEASE_WINDOW = 10;

const CLOSER_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      labels(first: 50) { nodes { name } }
      timelineItems(last: 10, itemTypes: [CLOSED_EVENT]) {
        nodes { ... on ClosedEvent { closer { __typename ... on Commit { oid } ... on PullRequest { mergeCommit { oid } } } } }
      }
    }
  }
}`;

interface CloserResponse {
  data: {
    repository: {
      issue: {
        labels: { nodes: { name: string }[] };
        timelineItems: {
          nodes: { closer?: { oid?: string; mergeCommit?: { oid: string } | null } | null }[];
        };
      } | null;
    };
  };
}

/** Reads the issue's labels and the commit that closed it (a pushed commit or a merged pull request). */
export async function closingFacts(
  repo: string,
  number: number,
  cwd: string,
): Promise<{ labels: string[]; fixCommit?: string }> {
  const [owner, name] = repo.split("/");
  const raw = await capture(
    [
      "gh",
      "api",
      "graphql",
      "-f",
      `query=${CLOSER_QUERY}`,
      "-F",
      `owner=${owner}`,
      "-F",
      `name=${name}`,
      "-F",
      `number=${number}`,
    ],
    cwd,
  );
  const issue = (JSON.parse(raw) as CloserResponse).data.repository.issue;
  if (!issue) throw new Error(`Issue #${number} not found in ${repo}`);
  const closer = issue.timelineItems.nodes.at(-1)?.closer;
  const fixCommit = closer?.oid ?? closer?.mergeCommit?.oid;
  return {
    labels: issue.labels.nodes.map((label) => label.name),
    ...(fixCommit ? { fixCommit } : {}),
  };
}

/**
 * Lists published releases newest first with what the retest decision needs. Stops as soon as the
 * decision is settled, so it never asks GitHub more than necessary.
 */
export async function desktopReleases(
  repo: string,
  purpose: RetestPurpose,
  cwd: string,
): Promise<DesktopRelease[]> {
  const gh = (...args: string[]) => capture(["gh", ...args], cwd);
  const listed = JSON.parse(
    await gh(
      "release",
      "list",
      "-R",
      repo,
      "--exclude-drafts",
      "--exclude-pre-releases",
      "--limit",
      String(RELEASE_WINDOW),
      "--json",
      "tagName",
    ),
  ) as { tagName: string }[];
  const releases: DesktopRelease[] = [];
  for (const { tagName: tag } of listed) {
    const assets = JSON.parse(await gh("release", "view", tag, "-R", repo, "--json", "assets")) as {
      assets: { name: string }[];
    };
    const names = assets.assets.map((asset) => asset.name);
    const signed = SIGNED_ASSETS.every((asset) => names.includes(asset));
    if (!signed) {
      releases.push({ tag, commit: "", signed });
      continue;
    }
    const commit = (await gh("api", `repos/${repo}/commits/${tag}`, "--jq", ".sha")).trim();
    if (purpose.kind !== "product-fix") {
      releases.push({ tag, commit, signed });
      break;
    }
    const status = (
      await gh("api", `repos/${repo}/compare/${purpose.fixCommit}...${commit}`, "--jq", ".status")
    ).trim();
    const containsFix = status === "ahead" || status === "identical";
    releases.push({ tag, commit, signed, containsFix });
    if (containsFix) break;
  }
  return releases;
}
