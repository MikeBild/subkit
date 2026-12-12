#!/usr/bin/env bun

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFER_MUTATION_FLAG,
  mutationDeferralWarning,
  parseMutationDeferral,
  releaseGateDescription,
} from "./lib/mutation-deferral.ts";
import {
  committedHighlightsProblems,
  highlightsFromBody,
  otherHighlightsHeading,
  RELEASE_NOTES_PATH,
  releaseBody,
  splitHighlightsFlag,
} from "./lib/release-highlights.ts";
import { releaseVersionWasUsed } from "./lib/release-history.ts";
import {
  assertReleaseRefsUnchanged,
  assertReleaseSourceUnchanged,
  releaseGateContext,
} from "./release-gate-provenance.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: REPO, encoding: "utf8" }).trim();
}

function isAncestorOfOriginMain(commit: string): boolean {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", commit, "origin/main"], {
      cwd: REPO,
      stdio: "ignore",
    });
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 1) return false;
    throw error;
  }
}

const problems: string[] = [];
function require_(condition: boolean, message: string): void {
  if (!condition) problems.push(message);
}

const highlightsFlag = splitHighlightsFlag(process.argv.slice(2));
if (highlightsFlag.error) {
  console.error(`release tag: ${highlightsFlag.error}`);
  process.exit(1);
}
const { mutation, rest: unexpectedArgs } = parseMutationDeferral(highlightsFlag.rest);
if (unexpectedArgs.length > 0) {
  console.error("release tag: unsupported arguments");
  console.error(
    "release model checks run locally. Use bun run verify llm-live explicitly for an opted-in live model check.",
  );
  process.exit(1);
}

const version = (
  JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as {
    version: string;
  }
).version;
const tag = `v${version}`;

console.log(`release tag: preparing ${tag}\n`);

git("fetch", "origin", "--tags", "--quiet");

const branch = git("rev-parse", "--abbrev-ref", "HEAD");
const head = git("rev-parse", "HEAD");
const originMain = git("rev-parse", "origin/main");
const dirty = git("status", "--porcelain");

require_(branch === "main", `on branch '${branch}' — releases are cut from main`);
type Draft = { body: string; isDraft: boolean } | null;
function readDraft(): Draft {
  try {
    return JSON.parse(
      execFileSync("gh", ["release", "view", tag, "--json", "body,isDraft"], {
        cwd: REPO,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    ) as Draft;
  } catch {
    return null;
  }
}
const draft = readDraft();
require_(draft === null || draft.isDraft, `${tag} already has a published release`);
const highlightSource = highlightsFlag.path
  ? readFileSync(resolve(highlightsFlag.path), "utf8")
  : (draft?.body ?? "");
const foreignHighlights = otherHighlightsHeading(highlightSource);
require_(
  foreignHighlights === null,
  `highlights are English only — remove "${foreignHighlights}" from the highlights`,
);
const { RELEASE_HISTORY } = (await import(join(REPO, RELEASE_NOTES_PATH))) as {
  RELEASE_HISTORY: { highlights?: Record<string, string[]> };
};
const highlights = RELEASE_HISTORY.highlights?.[version] ?? [];
const givenHighlights = highlightsFlag.path ? highlightsFromBody(highlightSource) : [];
for (const problem of committedHighlightsProblems(version, highlights, givenHighlights))
  problems.push(problem);
require_(dirty === "", `working tree is dirty:\n${dirty}`);
require_(
  head === originMain,
  `HEAD (${head.slice(0, 8)}) is not origin/main (${originMain.slice(0, 8)}) — push or pull first`,
);

function readLocalTag(): string {
  try {
    return git("rev-parse", "--verify", "--quiet", `refs/tags/${tag}`);
  } catch (error) {
    if ((error as { status?: number }).status === 1) return "";
    throw error;
  }
}
const localTag = readLocalTag();
const remoteTag = git("ls-remote", "--tags", "origin", `refs/tags/${tag}`);

require_(remoteTag === "", `${tag} already exists on origin — bump to the next version`);

try {
  const releaseRuns = execFileSync(
    "gh",
    [
      "run",
      "list",
      "--workflow",
      "release.yml",
      "--branch",
      tag,
      "--limit",
      "1",
      "--json",
      "databaseId",
    ],
    { cwd: REPO, encoding: "utf8" },
  );
  require_(
    !releaseVersionWasUsed(releaseRuns),
    `${tag} already appears in release workflow history — versions are never reused`,
  );
} catch (err) {
  problems.push(
    `cannot verify immutable release history for ${tag}: ${
      err instanceof Error ? err.message : String(err)
    }`,
  );
}
if (localTag !== "") {
  require_(
    localTag === head,
    `${tag} exists locally at ${localTag.slice(0, 8)} but HEAD is ${head.slice(0, 8)} ` +
      `— it was most likely created before a rebase. Delete it (git tag -d ${tag}) and re-run.`,
  );
}

if (problems.length > 0) {
  console.error("release tag: refusing to tag —\n");
  for (const p of problems) console.error(`  · ${p}`);
  process.exit(1);
}

if (mutation === "deferred") console.error(`${mutationDeferralWarning(tag)}\n`);
else {
  console.log("release tag: checking the mutation evidence (bun run quality release --check)\n");
  try {
    execFileSync("bun", ["run", "quality", "release", "--check"], {
      cwd: REPO,
      stdio: "inherit",
    });
  } catch {
    console.error(
      `release tag: refusing to tag ${tag} — no passing mutation evidence for this commit. ` +
        "Run `bun run quality release` first.",
    );
    process.exit(1);
  }
}

console.log("release tag: running the local model contract gate\n");
try {
  execFileSync("bun", ["scripts/release-model-contract.ts"], {
    cwd: REPO,
    stdio: "inherit",
  });
} catch {
  console.error(
    `release tag: refusing to tag ${tag} — the local model contract gate did not pass. ` +
      "Run bun scripts/release-model-contract.ts to inspect the failure.",
  );
  process.exit(1);
}

console.log("release tag: running the release gate (bun run verify release)\n");
try {
  execFileSync(
    "bun",
    ["run", "verify", "release", ...(mutation === "deferred" ? [DEFER_MUTATION_FLAG] : [])],
    { cwd: REPO, stdio: "inherit" },
  );
} catch {
  console.error(`release tag: refusing to tag ${tag} — bun run verify release failed.`);
  process.exit(1);
}

git("fetch", "origin", "main", "--quiet");
assertReleaseSourceUnchanged({
  verified: head,
  checkout: git("rev-parse", "HEAD"),
  dirty: git("status", "--porcelain"),
  onOriginMain: isAncestorOfOriginMain(head),
});
assertReleaseRefsUnchanged(
  localTag,
  readLocalTag(),
  git("ls-remote", "--tags", "origin", `refs/tags/${tag}`),
  head,
);
execFileSync(
  "gh",
  [
    "api",
    "--method",
    "POST",
    `repos/{owner}/{repo}/statuses/${head}`,
    "-f",
    "state=success",
    "-f",
    `context=${releaseGateContext(tag)}`,
    "-f",
    `description=${releaseGateDescription(mutation)}`,
    "--silent",
  ],
  { cwd: REPO, stdio: "inherit" },
);

assertReleaseRefsUnchanged(
  localTag,
  readLocalTag(),
  git("ls-remote", "--tags", "origin", `refs/tags/${tag}`),
  head,
);
const bodyFile = join(mkdtempSync(join(tmpdir(), "subkit-release-")), "body.md");
writeFileSync(bodyFile, releaseBody(highlights, draft?.body ?? ""));
execFileSync(
  "gh",
  draft
    ? ["release", "edit", tag, "--notes-file", bodyFile]
    : [
        "release",
        "create",
        tag,
        "--draft",
        "--target",
        head,
        "--title",
        `SubKit ${version}`,
        "--notes-file",
        bodyFile,
      ],
  { cwd: REPO, stdio: "inherit" },
);
console.log(`release tag: wrote the highlights into the draft release of ${tag}`);

if (localTag === "") git("tag", tag, head);
if (readLocalTag() !== head) throw new Error("Release tag no longer points to the verified commit");
console.log(`release tag: ${tag} → ${head.slice(0, 8)} (mutation: ${mutation})`);

const pushed = execFileSync("git", ["push", "--porcelain", "origin", `${head}:refs/tags/${tag}`], {
  cwd: REPO,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
process.stdout.write(pushed);
if (!pushed.split("\n").some((line) => line.startsWith("*\t") && line.endsWith("[new tag]")))
  throw new Error("Release tag was not newly created on origin; refusing version reuse");
console.log(`\nrelease tag: pushed ${tag}. Verify the deployed engine with:`);
console.log(`  bun run release verify -- --engine-url <url> --version ${version}`);
