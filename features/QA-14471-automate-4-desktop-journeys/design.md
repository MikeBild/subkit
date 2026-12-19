# QA-14471 design: desktop chat journeys in an in-process Engine suite

Binding answer (issue #1584, option 1): a qa-only **source-checkout receipt suite**, recorded in
`qa/runner/README.md` as the one documented exception to contract item 1. Nothing under `apps/`,
`packages/` or `scripts/` changes.

## Components

| Path | New/changed | Role |
|---|---|---|
| `qa/desktop-engine-inprocess/core.ts` | new | Pure core: source decision, journey verdicts, receipt |
| `qa/desktop-engine-inprocess/suite.ts` | new | Imperative shell: preflight (source, PostgreSQL), runs the harness, writes `cases.json`, `teardown.json`, exits 77 when blocked |
| `qa/desktop-engine-inprocess/chat-device-status.harness.ts` | new | `bun test` harness: Engine journey context + real `runRunner` + fake helper; records one verdict per journey in `$QA_VERDICTS` |
| `qa/runner/desktop-engine-inprocess.test.ts` | new | Tests of the pure core and of the catalog registration |
| `qa/journeys/catalog.json` | changed | Suite `desktop-engine-inprocess` (`kind: receipt`), 4 journeys `automated` |
| `qa/runner/README.md` | changed | Exception to item 1 |

Reused unchanged: `createJourneyCtx` (Engine on a disposable database in `DATABASE_URL`),
`runRunner`, `createFakeHelper`, `driver.fixture.ts`, `wrapTools`, `deviceGapNoteFor`,
`executeDeviceTool`, `DEVICE_TOOL_SPECS` (all from the subject's source).

## Types and functions (pure core)

```ts
type SourcePlan =
  | { kind: "checkout"; root: string }            // subject commit == checkout HEAD (main)
  | { kind: "worktree"; commit: string }          // release: its tagged commit
  | { kind: "missing"; reason: string };
planSource(subject: { commit?: string } | null, head: string | null, root: string): SourcePlan
type Verdict = { id; status: "passed" } | { id; status: "failed"; expected; actual } | { id; status: "blocked"; actual };
judge(id, expected, checks: { name; ok; observed }[]): Verdict
receipt(ids, verdicts, blockedReason?): { cases: Verdict[] }   // missing ids become blocked
```

## Edges

- PostgreSQL: `DATABASE_URL`, probed with `Bun.SQL` (`select 1`); unreachable → all journeys `blocked`, exit 77.
- Source: `QA_SUBJECT/subject-meta.json` or `release.json` commit; main runs in the checkout; a release runs
  in a detached `git worktree` of its commit with `bun install --frozen-lockfile`; failure → blocked, exit 77.
- Harness process: `bun test <harness>` with `LLM_PROVIDER=mock SKIP_DOCKER=1 TZ=UTC`, cwd = source root
  (its `bunfig.toml` preloads apply). A harness crash before a verdict leaves ids without verdict → `blocked`.

## Inputs and triggers

- Runner calls receipt suites as `command + evidenceDir` (`qa/runner/adapters/suite.ts:119`) and reads
  `cases.json` (`suite.ts:139-142`); `assessSuite` judges `cases[].status` (`qa/runner/core/outcome.ts:121`).
- `QA_SUBJECT` is set by `cli.ts env/run` (README "Subjects").

## Readback (independent channel)

- J1: `device_runners.capabilities.personal` contains `browser` with zero allowed websites; wrapped palette contains `browser_open`; note does not say the browser is not ready.
- J2: `capabilities.permissions` both false; no `computer_*` tool in the palette; note names Accessibility and Screen Recording.
- J3: `computer_snapshot` tool result is `outside_allowance` and says the person was asked and to retry; runner-to-main messages contain `ask_app` for Numbers.
  Since #1599 the runner waits for the person's `app_answer` to `ask_app`. The harness plays the desktop app with a person who has not answered, so the step ends at the Engine's deadline for a computer step (`COMMAND_DEADLINE_MS.computer`, 5 minutes) with the asked-and-retry result; the journey's time limit is that deadline plus the usual journey limit.
- J4: `capabilities.personal` empty; no tool of `DEVICE_TOOL_SPECS` offered (stricter than the product test); note says personal use is off and how to turn it on.

## Test plan

- `bun test qa/runner/desktop-engine-inprocess.test.ts`: `planSource` cases, `judge` failed/passed, `receipt` fills blocked, catalog registration (AC-1..AC-4).
- Live: `bun qa/runner/cli.ts run --target main --only <id>` for each id (AC-5) against the job's PostgreSQL.

## Decisions

- `bun test` instead of a plain script: the Engine test helpers rely on the preloads in `bunfig.toml`.
- Verdicts by soft checks, not `expect`: a violated criterion must become `failed` with expected/actual, not a crash.
- Black-box macOS rewrite and deferral rejected by the human's answer.
