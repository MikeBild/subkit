# Journey runner

Runs the suites in `qa/journeys/catalog.json` against one subject, judges every journey and reports the result.

| Layer | Path | Role |
|---|---|---|
| Core | `core/` | Pure functions: catalog, plan, outcome, issue text, redaction, growth |
| Adapters | `adapters/` | Docker, files, `gh`, SoFaKit verification API, suite processes |
| App | `app/` | One suite end to end, publishing, growth |
| CLI | `cli.ts` | `subject`, `env`, `plan`, `run`, `summary`, `lost-verdicts`, `specs`, `features`, `grow`, `labels`, `retest-target` |

## Subjects

- `--target main` builds the engine image, CLI binaries and Clipper archive from the checkout and signs `SHA256SUMS` with a one-time key.
- Without Docker, as in factory jobs, `--target main` compiles the Linux engine and CLI binaries directly. Journeys that call `docker` exit `77` and report `blocked`. Launcher journeys use the database `journeys` on the PostgreSQL in `DATABASE_URL` when it runs on loopback.
- The main subject also carries `subkit-desktop-runner.cjs`, the SubKit Desktop runner bundle built by `apps/desktop/scripts/build.ts --production` (the `dist/runner.cjs` the app forks). The black-box desktop chat suite `launcher-qa14476-desktop-chat` hosts it outside Electron; without it that suite reports `blocked`.
- `engine_config_digest` of the main subject is the ID of the image loaded on the machine that runs the suites, so launchers compare a running engine the same way for main and for a release.
- A suite that needs signed releases lists only `release` in `subjects` and says why in `releaseOnly`; `plan` names it as left out of a main run.
- A launcher that stops early reports its script, line and command (`qa/runner/launcher-trace.sh`), unless it writes its own `error` to `runner.json`.
- `--target vX.Y.Z` resolves the signed GitHub release.

`cli.ts env --subject <dir>` prints the environment every harness reads: `QA_SUBJECT`, `QA_RELEASE_PUBLIC_KEY` and a `PATH` whose `curl` shim serves the main build's release assets.

## Tiers

A journey may carry `"tier": "smoke" | "regression" | "full"` in the catalog. `run --tier <tier>` and `plan --tier <tier>` select the runnable journeys of that tier or a lower one: smoke ⊂ regression ⊂ full. A journey without a tier counts as `full`, so a run without `--tier` keeps its selection. With `--only`, the tier narrows the listed journeys or suites. A tier that selects no runnable journey exits with an error. Playwright and launcher suites run only the selected journeys; a receipt suite runs all of its cases.

## Feature specs

`features` checks `features/*/spec.md`, `features/INDEX.md`, every proof and the coverage of `packages/ui/contract/TARGET.md`; see [`features/README.md`](../../features/README.md).

## Journey contract

A suite is one command in the catalog. It must:

1. Start SubKit only from `qa/coverage/release-pin.json` and the subject's assets.
2. Isolate itself: its own Compose project from `QA_PROJECT`, ports from `SUBKIT_HOST_PORT`, `SUBKIT_DB_PORT` and `QA_FIXTURE_PORT`, its own keys.
3. Write one receipt with a verdict per journey id: `passed`, `failed` with `expected` and `actual`, or `blocked` with a reason.
   A suite that stops early names the step and its error: each undecided case carries `actual`, never `null`.
4. Read every effect back through an independent channel.
5. Put screenshots, logs and traces into the evidence directory, named after the journey id. For a failed journey, the issue gets the screenshot as an HTML document, and its files stay with the run for 14 days under `failed-evidence/<journey id>`. Files that cannot be checked for credentials, such as `trace.zip`, are left out and named.
6. Tear everything down and write `teardown.json`.
7. Exit `77` when the environment cannot run it.

**Documented exception to item 1: `desktop-engine-inprocess`.** The desktop chat journeys
(`desktop-chat-offers-browser-with-no-allowed-website`, `desktop-chat-names-missing-macos-permissions`,
`desktop-chat-asks-to-allow-app-not-allowed-yet`, `desktop-chat-names-personal-use-off`) run the real
SubKit Desktop runner (`runRunner`) in process against the Engine with the fake agent-desktop helper, so
they need the subject's *source*, not its release assets (decided in #1584). The suite
`qa/desktop-engine-inprocess/suite.ts` therefore runs the source of the subject commit named in
`QA_RELEASE`: for `--target main` the checkout itself (it refuses a checkout at another commit), for
`--target vX.Y.Z` a detached `git worktree` of the tagged commit with `bun install --frozen-lockfile`.
It runs `chat-device-status.harness.ts` through `bun test` on a disposable database in the PostgreSQL of
`DATABASE_URL`, reads every effect back through the device row in the Engine database, the wrapped tool
palette, the stored messages and the runner-to-desktop messages, writes `cases.json` and `teardown.json`
(no database or worktree left behind) and exits `77` without a source checkout or without PostgreSQL.
Items 2–7 apply unchanged; it uses no Compose project and no ports of its own.

A suite of `kind: "playwright"` runs `@playwright/test` specs. It gets the evidence directory as its argument and the selected journey ids in `QA_ONLY`, and its reporter writes `spec-results.json` through `core/playwright-receipt.ts`.

### Suites that stop early

The managed suites (`qa/cloud/first-party-managed.sh`) and `task-budget` write
`Stopped at <step>: <error>` for every case without a verdict. `qa/cloud/stopped.py` takes the
first source that has an error:

1. the field the harness recorded, for example `interruption`, `diagnostic` or `blocker`;
2. `journey-stop.json`, which [`journey-stop.mjs`](../cloud/journey-stop.mjs) writes for an uncaught
   error, with the line of the harness;
3. the last row of the report, when it stopped without a verdict and recorded its own error;
4. the stage in `launcher.json` and the last line the launcher printed.

A launcher names its stages and the reason of an Engine that exited with
[`launcher-stage.sh`](../lib/launcher-stage.sh); one that does not is reported as the stage `launcher`.
It must leave its error on stderr, because a receipt reads no log file. `stopped-launcher.test.ts` stops
each launcher of the Cockpit suites for real. A missing prerequisite (exit 77) makes the cases `blocked`.

Keys, tokens, and passwords in addresses are redacted. `harness-screens.test.ts` compares the test
IDs and the awaited texts in these harnesses with the Cockpit sources, so a renamed control or a
reworded message fails the runner tests instead of a nightly run. Shared ways through the Cockpit live
in [`qa/lib/cockpit-screens.mjs`](../lib/cockpit-screens.mjs). A harness that reads the answers of a
page it opens records them with [`qa/lib/page-responses.mjs`](../lib/page-responses.mjs): Chromium
drops the answers of the page being left.

## Outcomes

| Outcome | Meaning | Effect |
|---|---|---|
| `passed` | Every journey passed with readback | Receipt to SoFaKit |
| `regression` | A journey observed a contract violation | Issue `found-by-qa`; critical and major go to the fixer |
| `blocked` | Environment, timeout or cleanup failed | Receipt with the last redacted log lines |
| `inconclusive` | No decisive observation | Receipt only |

Only runs on `main` and on release tags file or update issues; a run from another branch leaves its report and receipts. Issues are deduplicated by journey and failure signature. A repeated failure comments on the open issue; a failure after a fix reopens it. A `known-failing` journey that fails files nothing while the tracking issue in its catalog field `issue` is open; once that issue is closed, its failure is reported like any other. Closing a `found-by-qa` issue as completed retests its journey. The retest is bound to the issue's factory task; when SoFaKit has no task for the issue (`task_not_found`), the runner opens an unbound verification ticket instead, so the journey still runs and leaves a receipt. A suite the runner cannot start (for example a refused ticket) fails `run` with `journeys-suite-not-run` instead of ending green.

### Suites without a verdict

A blocked or inconclusive suite does not fail a run. The summary starts with the number of such
suites. After the summary, the report job calls `lost-verdicts`, which compares the run with the
previous one:

- A planned suite that ended `blocked` or `inconclusive`, or that no shard reported, has no verdict.
  Journeys with catalog status `blocked` or `spec-only` never count.
- From the second run in a row on, one issue labelled `journeys-without-verdict` names the suite, its
  journeys and the reason. Later runs update that issue, close it once every listed suite has a
  verdict again, and reopen it when a suite is lost again.
- Main and release runs form one sequence. A run that does not plan a suite, for example a main-only
  suite in a release run, neither counts nor clears it. Runs narrowed with `only`, retests and runs
  from other branches are not compared.
- The counts travel from run to run in the artifact `suite-verdicts` (kept 90 days). The issue is
  only written from them, so editing it by hand changes nothing.

Without GitHub, compare two sets of reports locally; `--previous` takes the state the first call wrote:

```sh
plan=$(bun qa/runner/cli.ts plan --only <suite>)
bun qa/runner/cli.ts lost-verdicts --plan "$plan" --state first.json run-1/reports.json
bun qa/runner/cli.ts lost-verdicts --plan "$plan" --previous first.json --state second.json run-2/reports.json
```

### Desktop retests on issue closure

A closed issue retests on main with the integration commit (the workflow's checkout) as the
journey driver. Linux cases run against the main build as before. A Desktop (macOS-only) case
cannot run on main, so Plan shards calls `bun qa/runner/cli.ts desktop-retest --issue N --journey
ID --driver SHA` to choose the signed product:

- By default the issue's closer (the merged pull request's merge commit or the closing commit) is
  the fix. The newest published release with the signed macOS build whose commit contains that fix
  is selected. An older signed release never stands in for an unreleased product fix.
- Only an issue labelled `retest:driver-only` (the closure corrected the journey driver alone)
  retests on the latest signed release.
- Otherwise the run names the missing prerequisite in a `desktop-signed-subject-missing` error:
  `fix-identity`, `signed-release` or `signed-release-with-fix`. Summarize repeats it and still
  fails with `journeys-retest-missing`, because no receipt exists for the requested case.

The selected tag and product commit appear in the `desktop-retest-subject` notice and, with the
driver commit, in the journeys digest (`desktopTarget`, `desktopCommit`, `commit`). The Desktop job
refuses to run when its checkout or the resolved release differs from the plan, and passes the
retest to the run so a passing case confirms the issue with its receipt.

## Native input and preference journeys

On Apple Silicon macOS with Accessibility access, use the exact signed release tag
resolved for the nightly run (the historical v12.1.6 setup is not a fixed target):

```sh
bun qa/runner/cli.ts run --target vX.Y.Z --platform macos-arm64 --only desktop-correct-malformed-invitation-input
bun qa/runner/cli.ts run --target vX.Y.Z --platform macos-arm64 --only desktop-language-persists
```

The local suite verifies and installs that release's DMG, records its tag and SHA-256
in `desktop-subject.json`, runs each case with a disposable profile, and removes the
locally copied bundle (a verified bundle supplied by the hosted workflow is retained). Each case writes its own `nightly/<id>/result.json` with native
observations. The language case uses a second process on the same profile and
restores the original observed selection. Unsupported hosts return 77; a missing
native capability is not a product failure.

Desktop receipts retain driver assertions with separate expected values, observed
values and observation channels. Steps that were not reached are marked `not_run`.
The uploaded `receipts.json` includes the native case verdicts and the actual
`desktop-subject.json` identity (release tag, DMG SHA-256 and product commit).
Local runs refuse to launch while Desktop is already running. Cleanup signals only
processes launched by the runner; an updater relaunch outside that ownership must
be closed before another phase can start. Browsers opened through LaunchServices
remain part of the user's session; browsers explicitly spawned by the harness are
tracked and stopped on completion or failure.

## Historical Skills inventory coverage

The column toggle (#1355) and name sorting (#1354) are historical contracts for
signed `v14.9.2` at `8f1eaa8d8caf7671ab16fe754e8074979c65807a`. Their catalog
`releaseTarget` is enforced by the same selection function in planning and
execution, including explicit case requests and grouped suite requests. Current
main and other releases omit these cases while retaining the other inventory cases.
The current Skills table is tracked separately in #1356.

On a Docker-capable runner, replay both against the verified release:

```sh
bun qa/runner/cli.ts run --target v14.9.2 --only cockpit-skills-inventory-column-toggle-b,cockpit-skills-inventory-name-sort-b
```

The launcher still verifies release signatures and binary digests; target matching
alone is not signature verification. Inspect both individual attempts and the
suite receipt, including Engine-log correlation. The toggle must remove its
header and one cell per row, then restore them. A kind-only `plan --kind release`
has no resolved version identity and therefore does not select historical-only
cases. The workflow passes `plan --subject <prepared-directory>` so planning reads
validated tag and commit metadata from `subject-meta.json`. Nightly Desktop planning
resolves its separate release target instead of borrowing the main subject identity.
`run --suites` assigns suites to a shard; `--only` independently narrows their cases.
A run without `--suites` plans its own suites: a requested journey whose suite runs on another
platform or for another subject kind (for example a `desktop-nightly` journey in a Linux
`run --target main --only <id>`) gets a `blocked` verdict in the receipt with that environment as
reason, and the run exits `77` when nothing else ran. Sharded runs name their suites and leave
such a journey to the shard of its own platform.
With both historical IDs, the Skills suite executes exactly those two cases; without
`--only`, the whole suite executes its six eligible cases on v14.9.2 (four on main).

Issue #1355 publication is split because the factory App cannot push workflow files.
Both manual/nightly workflow-step variants in `historical-cli.test.ts` run
unconditionally. Until the owner applies the PR's **Workflow patch for the owner**,
the ordinary `bun test qa/runner/historical-cli.test.ts` command must report seven
passes and two failures. With the patch it must report nine passes; reverting both
planning commands must restore the two failures. No environment flag is required.
Passing these selection tests does not establish signed historical browser evidence.
