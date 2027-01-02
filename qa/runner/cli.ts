import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { closingFacts, desktopReleases } from "./adapters/desktop-releases.ts";
import { withoutDockerEnv } from "./adapters/environment.ts";
import { loadFeatureTree } from "./adapters/features.ts";
import { githubClient } from "./adapters/github.ts";
import { sofakitClient } from "./adapters/sofakit.ts";
import { buildMainSubject, installSubject, resolveReleaseSubject } from "./adapters/subject.ts";
import { capture, readJson } from "./adapters/system.ts";
import { previousVerdictState } from "./adapters/verdict-state.ts";
import { GROWTH_LABEL, grow } from "./app/grow.ts";
import { LOST_VERDICT_LABEL, publishLostVerdicts } from "./app/lost-verdicts.ts";
import { readReports, runSuites, type SuiteReport } from "./app/run.ts";
import { type Catalog, PLATFORMS, type Platform, parseCatalog, SURFACES } from "./core/catalog.ts";
import {
  DRIVER_ONLY_LABEL,
  desktopRetestSubject,
  isDesktopCase,
  retestPurpose,
} from "./core/desktop-retest.ts";
import { checkFeatures } from "./core/feature-check.ts";
import {
  lacksVerdict,
  listedSuites,
  nextVerdictState,
  parseVerdictState,
} from "./core/lost-verdicts.ts";
import {
  blockedByEnvironment,
  blockedReport,
  journeysForTier,
  releaseOnlySuites,
  selectSuites,
  shard,
  suitesRunning,
  type TriggerKind,
  tierOf,
  type UnplannedJourney,
  unplannedJourneys,
} from "./core/plan.ts";
import { markerOf, verifiedComment } from "./core/publication.ts";
import { retestVerdict, suitesNotRun } from "./core/retest.ts";
import { renderSpecs } from "./core/specs.ts";
import { occurrenceOf, type Subject, subjectLabel, validateSubject } from "./core/subject.ts";

const ROOT = resolve(import.meta.dir, "../..");
const REPO = process.env.GITHUB_REPOSITORY ?? "MikeBild/subkit";
const CATALOG = join(ROOT, "qa/journeys/catalog.json");
const LABELS = [
  { name: "found-by-qa", color: "B60205", description: "Found by an automated end-user journey" },
  { name: GROWTH_LABEL, color: "0E8A16", description: "Automates specified end-user journeys" },
  {
    name: DRIVER_ONLY_LABEL,
    color: "C5DEF5",
    description: "Closing retests only the corrected journey driver on the latest signed release",
  },
  {
    name: LOST_VERDICT_LABEL,
    color: "FBCA04",
    description: "Journey suites that gave no verdict in two runs in a row",
  },
  ...["critical", "major", "minor"].map((severity) => ({
    name: `severity:${severity}`,
    color: "D93F0B",
    description: `${severity} defect`,
  })),
  ...SURFACES.map((surface) => ({
    name: `surface:${surface}`,
    color: "1D76DB",
    description: `Journey surface ${surface}`,
  })),
];

const log = (line: string) => process.stderr.write(`${line}\n`);

async function loadCatalog(): Promise<{ catalog: Catalog; version: string }> {
  const raw = await readFile(CATALOG, "utf8");
  return {
    catalog: parseCatalog(JSON.parse(raw)),
    version: createHash("sha256").update(raw).digest("hex").slice(0, 12),
  };
}

function platformOf(value: string | undefined): Platform {
  const platform = (value ?? "linux-x64") as Platform;
  if (!PLATFORMS.includes(platform)) throw new Error(`Unknown platform ${value}`);
  return platform;
}

const listOf = (value: string | undefined): string[] | undefined =>
  value?.trim() ? value.split(/[\s,]+/).filter(Boolean) : undefined;

const selectionOf = (
  catalog: Catalog,
  only: string | undefined,
  tier: string | undefined,
): string[] | undefined =>
  tier?.trim() ? [...journeysForTier(catalog, tierOf(tier.trim()), listOf(only))] : listOf(only);

async function readSubject(dir: string): Promise<Subject> {
  return validateSubject(
    JSON.parse(await readFile(join(dir, "subject-meta.json"), "utf8")) as Subject,
  );
}

async function prepareSubject(
  target: string,
  dir: string,
  platform: Platform = "linux-x64",
): Promise<Subject> {
  await mkdir(dir, { recursive: true });
  const subject =
    target === "main" || target.startsWith("main=")
      ? await buildMainSubject(ROOT, join(dir, "assets"))
      : await resolveReleaseSubject(ROOT, target, dir, platform === "macos-arm64");
  if (target.startsWith("main=") && !subject.commit.startsWith(target.slice(5)))
    throw new Error(`Check out ${target.slice(5)} before running against it`);
  await writeFile(join(dir, "subject-meta.json"), `${JSON.stringify(subject, null, 2)}\n`);
  return subject;
}

function sofakitFromEnv() {
  const baseUrl = process.env.SOFAKIT_URL;
  const token = process.env.SOFAKIT_TOKEN;
  if (!baseUrl || !token) return null;
  return sofakitClient({
    baseUrl,
    token,
    repo: REPO,
    ...(process.env.SOFAKIT_WORKSPACE ? { workspace: process.env.SOFAKIT_WORKSPACE } : {}),
  });
}

const githubFromEnv = () => (process.env.QA_PUBLISH === "1" ? githubClient(REPO, ROOT) : null);

function summarize(reports: readonly SuiteReport[], subject: Subject | null): string {
  const count = (outcome: string) => reports.filter((report) => report.outcome === outcome).length;
  const lines = [
    `## Journeys${subject ? ` on ${subjectLabel(subject)}` : ""}`,
    "",
    `**${reports.filter((report) => lacksVerdict(report.outcome)).length} of ${reports.length} suites without a verdict** (blocked or inconclusive)`,
    "",
    `${reports.length} suites · ${count("passed")} passed · ${count("regression")} regression · ${count("blocked")} blocked · ${count("inconclusive")} inconclusive`,
    "",
    "| Suite | Outcome | Cases | Issues |",
    "|---|---|---|---|",
  ];
  for (const report of [...reports].sort(
    (a, b) => a.outcome.localeCompare(b.outcome) || a.suite.localeCompare(b.suite),
  )) {
    const passed = report.cases.filter((row) => row.status === "passed").length;
    const issues = [
      ...new Set(report.cases.flatMap((row) => (row.issue ? [`#${row.issue}`] : []))),
    ].join(" ");
    lines.push(
      `| \`${report.suite}\` | ${report.outcome} | ${passed}/${report.cases.length} | ${issues} |`,
    );
  }
  const publicationRows = reports.flatMap((report) =>
    report.cases.flatMap((row) => (row.publication ? [{ suite: report.suite, ...row }] : [])),
  );
  if (publicationRows.length) {
    lines.push("", "| Suite / Case | Outcome | Issue publication | Run |", "|---|---|---|---|");
    for (const row of publicationRows) {
      const publication = row.publication!;
      const result =
        publication.status === "failed"
          ? `failed (${publication.reason})`
          : publication.status === "published"
            ? `published #${row.issue}`
            : "disabled";
      lines.push(
        `| \`${row.suite} / ${row.id}\` | ${row.status} | ${result} | [workflow run](${publication.runUrl}) |`,
      );
    }
  }
  for (const report of reports.filter((entry) => entry.diagnostic))
    lines.push(
      "",
      `<details><summary>${report.suite}: ${report.reason}</summary>`,
      "",
      "~~~text",
      report.diagnostic?.replace(/~~~/g, "~ ~ ~") ?? "",
      "~~~",
      "",
      "</details>",
    );
  return `${lines.join("\n")}\n`;
}

async function commandSubject(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { target: { type: "string" }, out: { type: "string" }, platform: { type: "string" } },
  });
  const subject = await prepareSubject(
    values.target ?? "main",
    resolve(values.out ?? ".journeys/subject"),
    platformOf(values.platform),
  );
  process.stdout.write(
    `${JSON.stringify({ tag: subject.tag, kind: subject.kind, image: subject.engineImage })}\n`,
  );
}

async function commandEnv(args: string[]) {
  const { values } = parseArgs({ args, options: { subject: { type: "string" } } });
  const dir = resolve(values.subject ?? ".journeys/subject");
  const env = await installSubject(ROOT, await readSubject(dir), join(dir, "subject.json"));
  process.stdout.write(
    `${Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n")}\n`,
  );
}

async function commandPlan(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      kind: { type: "string" },
      subject: { type: "string" },
      platform: { type: "string" },
      shards: { type: "string" },
      only: { type: "string" },
      tier: { type: "string" },
      retest: { type: "string" },
    },
  });
  const { catalog } = await loadCatalog();
  const kind = values.kind === "release" ? "release" : "main";
  const request = {
    platform: platformOf(values.platform),
    subject: values.subject ? await readSubject(resolve(values.subject)) : ({ kind } as Subject),
    only: selectionOf(catalog, values.only, values.tier),
    retestFirst: new Set(listOf(values.retest) ?? []),
  };
  for (const { name, reason } of releaseOnlySuites(catalog, request))
    process.stderr.write(`::notice title=release-only-suite::${name} is left out: ${reason}\n`);
  const planned = selectSuites(catalog, request);
  const groups = shard(planned, Math.max(1, Number(values.shards ?? "1")));
  process.stdout.write(
    `${JSON.stringify({ include: groups.map((suites, index) => ({ shard: index + 1, suites: suites.join(",") })) })}\n`,
  );
}

async function commandRun(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      target: { type: "string" },
      subject: { type: "string" },
      suites: { type: "string" },
      only: { type: "string" },
      tier: { type: "string" },
      platform: { type: "string" },
      trigger: { type: "string" },
      occurrence: { type: "string" },
      retest: { type: "string" },
      out: { type: "string" },
    },
  });
  const { catalog, version } = await loadCatalog();
  const only = selectionOf(catalog, values.only, values.tier);
  const workDir = resolve(values.out ?? ".journeys/run");
  await mkdir(workDir, { recursive: true });
  const subjectDir = values.subject ? resolve(values.subject) : join(workDir, "subject");
  const platform = platformOf(values.platform);
  let subject: Subject;
  let subjectEnv: Record<string, string>;
  try {
    subject = values.subject
      ? await readSubject(subjectDir)
      : await prepareSubject(values.target ?? "main", subjectDir, platform);
    subjectEnv = await withoutDockerEnv(
      ROOT,
      await installSubject(ROOT, subject, join(subjectDir, "subject.json")),
    );
  } catch (error) {
    const reason =
      `Signed subject or installation prerequisite unavailable: ${error instanceof Error ? error.message : String(error)}`.slice(
        0,
        2000,
      );
    const selected = selectSuites(catalog, {
      platform,
      subject: { kind: values.target === "release" ? "release" : "main" } as Subject,
      ...(only ? { only } : {}),
    }).filter((entry) => !values.suites || listOf(values.suites)?.includes(entry.name));
    const reports = selected.map((entry) => ({
      suite: entry.name,
      outcome: "blocked" as const,
      reason,
      cases: catalog.suites[entry.name]!.cases.filter((id) => !only || only.includes(id)).map(
        (id) => ({ id, status: "blocked", actual: reason }),
      ),
    }));
    for (const report of reports) {
      const evidenceDir = join(workDir, report.suite, "evidence");
      await rm(evidenceDir, { recursive: true, force: true });
      await mkdir(evidenceDir, { recursive: true });
      await writeFile(
        join(evidenceDir, "spec-results.json"),
        JSON.stringify({ cases: report.cases }),
      );
    }
    await writeFile(join(workDir, "reports.json"), JSON.stringify(reports, null, 2));
    await writeFile(
      join(workDir, "spec-results.json"),
      JSON.stringify({
        cases: reports.flatMap((report) => report.cases.map((row) => ({ ...row, reason }))),
      }),
    );
    process.stdout.write(summarize(reports, null));
    process.exitCode = 77;
    return;
  }
  const named = listOf(values.suites);
  const suites =
    (named && values.tier?.trim() ? suitesRunning(catalog, named, only ?? []) : named) ??
    selectSuites(catalog, { platform, subject, ...(only ? { only } : {}) }).map(
      (entry) => entry.name,
    );
  const trigger = (values.trigger ?? "manual") as TriggerKind;
  const runId = process.env.GITHUB_RUN_ID ?? `local-${Date.now()}`;
  const retest = retestOf(values.retest);
  const ran = await runSuites(
    {
      repo: REPO,
      catalog,
      catalogVersion: version,
      suites,
      subject,
      subjectEnv,
      trigger,
      occurrence: values.occurrence ?? occurrenceOf(trigger, subject, new Date(), runId),
      runnerRevision: (await capture(["git", "rev-parse", "HEAD"], ROOT)).trim(),
      runUrl: process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : `https://github.com/${REPO}/tree/${subject.commit}`,
      attemptId: `${runId}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`,
      workDir,
      root: ROOT,
      platform,
      ...(process.env.QA_CHROMIUM_EXECUTABLE
        ? { browser: process.env.QA_CHROMIUM_EXECUTABLE }
        : {}),
      ...(process.env.QA_PLAYWRIGHT_MODULE
        ? { playwrightModule: process.env.QA_PLAYWRIGHT_MODULE }
        : {}),
      ...(only ? { only } : {}),
      ...(retest ? { retest } : {}),
    },
    { sofakit: sofakitFromEnv(), github: githubFromEnv(), log },
  );
  // A run that plans its own suites reports a requested journey it cannot start here as blocked.
  const blocked = named ? [] : blockedByEnvironment(catalog, platform, subject, only);
  for (const entry of blocked) {
    const evidenceDir = join(workDir, entry.suite, "evidence");
    await rm(evidenceDir, { recursive: true, force: true });
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(
      join(evidenceDir, "spec-results.json"),
      JSON.stringify({ cases: blockedReport(entry).cases }, null, 2),
    );
    process.stderr.write(
      `::warning title=journeys-blocked::${entry.cases.join(", ")} blocked: ${entry.reason}\n`,
    );
  }
  const reports: readonly SuiteReport[] = [...ran, ...blocked.map(blockedReport)];
  await writeFile(join(workDir, "reports.json"), `${JSON.stringify(reports, null, 2)}\n`);
  await writeFile(
    join(workDir, "spec-results.json"),
    JSON.stringify({ cases: reports.flatMap((report) => report.cases) }, null, 2),
  );
  process.stdout.write(summarize(reports, subject));
  // Sharded runs name their suites; the shard holding the first planned suite reports for all.
  const lead = selectSuites(catalog, { platform, subject, ...(only ? { only } : {}) })[0]?.name;
  if (!named || (lead !== undefined && named.includes(lead)))
    reportUnplanned(
      unplannedJourneys(catalog, platform, subject, only).filter(
        (row) => !blocked.some((entry) => entry.cases.includes(row.id)),
      ),
    );
  failIfSuitesNotRun(reports);
  // Like a suite that exits 77: nothing could run in this environment.
  if (blocked.length && ran.length === 0 && !process.exitCode) process.exitCode = 77;
  if (!retest) return;
  failUnlessRetestPassed(retest, reports);
  if (process.env.QA_PUBLISH === "1") await reportRetest(retest, reports, subject);
}

/** A requested journey that no suite runs still gets a row in the report, with the reason (#1611). */
function reportUnplanned(rows: readonly UnplannedJourney[]) {
  if (!rows.length) return;
  const lines = ["", "| Requested journey | Status | Reason |", "|---|---|---|"];
  for (const row of rows) {
    lines.push(`| \`${row.id}\` | ${row.status} | ${row.reason} |`);
    process.stderr.write(
      `::warning title=journeys-requested-not-run::${row.id} was requested but not run: ${row.reason}\n`,
    );
  }
  process.stdout.write(`${lines.join("\n")}\n`);
}

/** A suite the runner could not start fails the shard instead of ending green. */
function failIfSuitesNotRun(reports: readonly SuiteReport[]) {
  const notRun = suitesNotRun(reports);
  for (const line of notRun)
    process.stderr.write(`::error title=journeys-suite-not-run::${line.replace(/\r?\n/g, " ")}\n`);
  if (notRun.length) process.exitCode = 1;
}

/** A retest decides whether an issue is verified, so a journey that did not pass fails the command. */
function failUnlessRetestPassed(
  retest: { number: number; journey: string },
  reports: readonly SuiteReport[],
) {
  const verdict = retestVerdict(reports, retest.journey);
  if (verdict.kind !== "not-passed") return;
  const message = `Retest of ${retest.journey} (#${retest.number}) did not pass: ${verdict.statuses.join(", ")}. ${verdict.reasons.join("; ")}`;
  process.stdout.write(`\n${message}\n`);
  process.stderr.write(`::error title=journeys-retest-not-passed::${message}\n`);
  process.exitCode = 1;
}

async function reportRetest(
  retest: { number: number; journey: string },
  reports: readonly SuiteReport[],
  subject: Subject,
) {
  const row = reports
    .filter((report) => report.error === undefined)
    .flatMap((report) => report.cases)
    .find((entry) => entry.id === retest.journey);
  if (row?.status !== "passed") return;
  const runUrl = `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${REPO}/actions/runs/${process.env.GITHUB_RUN_ID ?? ""}`;
  await githubClient(REPO, ROOT).comment(
    retest.number,
    verifiedComment(retest.journey, subject, runUrl),
  );
}

async function commandRetestTarget(args: string[]) {
  const { values } = parseArgs({ args, options: { issue: { type: "string" } } });
  const number = Number(values.issue);
  const issues = await githubClient(REPO, ROOT).issuesWithLabel("found-by-qa");
  const issue = issues.find((entry) => entry.number === number);
  const journey =
    issue && /<!-- subkit-journey:([a-z0-9-]+):[0-9a-f]{16} -->/.exec(issue.body)?.[1];
  process.stdout.write(
    `${JSON.stringify(journey ? { journey, retest: `${number}:${journey}` } : {})}\n`,
  );
}

/**
 * Chooses the signed macOS subject for an issue-close retest of a Desktop case. Prints
 * `{"desktop":false}` for other cases, otherwise the selected tag and commit or the missing prerequisite.
 */
async function commandDesktopRetest(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { issue: { type: "string" }, journey: { type: "string" }, driver: { type: "string" } },
  });
  const number = Number(values.issue);
  const driverCommit = values.driver ?? "";
  if (!Number.isInteger(number) || number < 1) throw new Error("--issue needs an issue number");
  if (!/^[a-f0-9]{40}$/.test(driverCommit)) throw new Error("--driver needs the full commit SHA");
  const { catalog } = await loadCatalog();
  if (!values.journey || !isDesktopCase(catalog, values.journey)) {
    process.stdout.write(`${JSON.stringify({ desktop: false })}\n`);
    return;
  }
  const purpose = retestPurpose(await closingFacts(REPO, number, ROOT));
  const releases = purpose.kind === "unknown-fix" ? [] : await desktopReleases(REPO, purpose, ROOT);
  const decision = desktopRetestSubject({ driverCommit, purpose, releases });
  process.stdout.write(`${JSON.stringify({ desktop: true, ...decision })}\n`);
}

function digestOf(reports: readonly SuiteReport[]) {
  const count = (outcome: string) => reports.filter((report) => report.outcome === outcome).length;
  const cases = reports.flatMap((report) => report.cases);
  return {
    schema: "journeys-digest.v1",
    suites: reports.length,
    passed: count("passed"),
    regression: count("regression"),
    blocked: count("blocked"),
    inconclusive: count("inconclusive"),
    journeys: cases.length,
    journeysPassed: cases.filter((row) => row.status === "passed").length,
    journeysFailed: cases.filter((row) => row.status === "failed").length,
    issues: [...new Set(cases.flatMap((row) => (row.issue ? [row.issue] : [])))].slice(0, 20),
  };
}

function retestOf(value: string | undefined) {
  return value ? { number: Number(value.split(":")[0]), journey: value.split(":")[1]! } : undefined;
}

async function commandSummary(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { digest: { type: "string" }, retest: { type: "string" } },
  });
  const reports = await readReports(positionals);
  process.stdout.write(summarize(reports, null));
  if (values.digest) await writeFile(values.digest, `${JSON.stringify(digestOf(reports))}\n`);
  if (reports.some((report) => report.error)) process.exitCode = 1;
  // The journeys workflow's Summarize step passes the issue retest as RETEST in its environment.
  const retest = retestOf(values.retest ?? (process.env.RETEST || undefined));
  if (retest) failUnlessRetestPassed(retest, reports);
}

const plannedSuites = (plans: readonly string[]): string[] =>
  plans.flatMap((plan) =>
    (JSON.parse(plan) as { include: { suites: string }[] }).include.flatMap(
      (entry) => listOf(entry.suites) ?? [],
    ),
  );

/**
 * Compares this run with the previous one, writes the state for the next run and, with QA_PUBLISH=1,
 * keeps the one collected issue about suites without a verdict up to date.
 */
async function commandLostVerdicts(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      plan: { type: "string", multiple: true },
      previous: { type: "string" },
      state: { type: "string" },
    },
  });
  if (!values.plan?.length || !values.state)
    throw new Error("lost-verdicts needs --plan <plan JSON> and --state <file to write>");
  const publish = process.env.QA_PUBLISH === "1";
  const runId = process.env.GITHUB_RUN_ID ?? "";
  const previous = values.previous
    ? parseVerdictState(await readJson(values.previous))
    : publish
      ? await previousVerdictState(REPO, runId, ROOT)
      : null;
  const { catalog } = await loadCatalog();
  const state = nextVerdictState(previous, {
    catalog,
    planned: plannedSuites(values.plan),
    reports: await readReports(positionals),
    runUrl: `https://github.com/${REPO}/actions/runs/${runId}`,
  });
  // Written before the issue changes, so a failed GitHub call does not lose this run's count.
  await writeFile(values.state, `${JSON.stringify(state, null, 2)}\n`);
  const issue = publish
    ? await publishLostVerdicts(githubClient(REPO, ROOT), state)
    : { kind: "none" as const };
  const count = listedSuites(state).length;
  process.stdout.write(
    `\n${count} suites without a verdict in two or more runs in a row${issue.kind === "none" ? "" : ` · issue #${issue.number} ${issue.kind}`}\n`,
  );
}

async function commandSpecs(args: string[]) {
  const { values } = parseArgs({ args, options: { check: { type: "boolean" } } });
  const { catalog } = await loadCatalog();
  const base = join(ROOT, "qa/journeys");
  const wanted = renderSpecs(catalog);
  const existing = (
    await capture(
      [
        "git",
        "ls-files",
        "--others",
        "--cached",
        "--exclude-standard",
        "--deduplicate",
        "qa/journeys",
      ],
      ROOT,
    )
  )
    .split("\n")
    .filter((path) => path.endsWith(".md"))
    .map((path) => path.slice("qa/journeys/".length));
  const stale: string[] = [];
  for (const [name, content] of wanted) {
    const path = join(base, name);
    if ((await readFile(path, "utf8").catch(() => "")) === content) continue;
    stale.push(name);
    if (!values.check) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }
  }
  for (const name of existing.filter((entry) => !wanted.has(entry))) {
    stale.push(name);
    if (!values.check) await rm(join(base, name), { force: true });
  }
  if (values.check && stale.length) {
    log(
      `${stale.length} journey specs are out of date, for example qa/journeys/${stale[0]}; run bun qa/runner/cli.ts specs`,
    );
    process.exitCode = 1;
  }
}

async function commandFeatures() {
  const { catalog } = await loadCatalog();
  const report = checkFeatures(loadFeatureTree(ROOT, catalog));
  for (const problem of report.problems) log(problem);
  process.stdout.write(
    `${report.specs} specs · ${report.criteria} acceptance criteria · ${report.proofs} proofs · ${report.problems.length} problems\n`,
  );
  if (report.problems.length) process.exitCode = 1;
}

async function commandGrow(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      count: { type: "string" },
      "per-spec": { type: "string" },
      "max-open": { type: "string" },
      "dry-run": { type: "boolean" },
    },
  });
  const { catalog } = await loadCatalog();
  const specs = (await capture(["git", "ls-files", "features"], ROOT)).split("\n").filter(Boolean);
  const github = githubClient(REPO, ROOT);
  const result = await grow(
    REPO,
    catalog,
    specs,
    {
      total: Number(values.count ?? "20"),
      perSpec: Number(values["per-spec"] ?? "5"),
      maxOpen: Number(values["max-open"] ?? "4"),
      dryRun: values["dry-run"] === true,
    },
    { github, sofakit: sofakitFromEnv(), log },
  );
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

async function commandLabels() {
  await githubClient(REPO, ROOT).ensureLabels(LABELS);
}

async function commandMarker(args: string[]) {
  const [journey, expected] = args;
  process.stdout.write(
    `${await markerOf(journey!, { id: journey!, status: "failed", expected, evidence: [] })}\n`,
  );
}

const COMMANDS: Record<string, (args: string[]) => Promise<void>> = {
  subject: commandSubject,
  env: commandEnv,
  plan: commandPlan,
  run: commandRun,
  "retest-target": commandRetestTarget,
  "desktop-retest": commandDesktopRetest,
  summary: commandSummary,
  "lost-verdicts": commandLostVerdicts,
  specs: commandSpecs,
  features: commandFeatures,
  grow: commandGrow,
  labels: commandLabels,
  marker: commandMarker,
};

const [command, ...rest] = process.argv.slice(2);
const handler = command ? COMMANDS[command] : undefined;
if (!handler) {
  log(`Usage: bun qa/runner/cli.ts <${Object.keys(COMMANDS).join("|")}> [options]`);
  process.exit(2);
}
await handler(rest);
