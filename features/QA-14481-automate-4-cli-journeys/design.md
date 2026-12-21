# QA-14481 design

All harness changes stay under `qa/`; the only other change is the lowered German-text budget in
`apps/engine/scripts/audit/allowlists/german-text.txt` (an audit allowlist, as `.factory/rules.md` asks when a
German journey is translated). One launcher suite `launcher-qa14481-cli` in `qa/journeys/catalog.json`,
harness in `qa/cli/qa14481/`, following the QA-14477 launcher (`qa/cli/qa14477/`).

- `local.sh`: the QA-14477 launcher shell (readiness probes, exit 77 with a blocked receipt per selected journey,
  release pin, signed CLI). For the package journey it starts a second Engine of the same signed binary as the
  isolated target workspace on a sibling database (`target-database.mjs`), killed and dropped before the shared
  teardown. The target Engine's log is checked with `qa/lib/verify-log.py`; a missing or unexplained request
  downgrades that journey.
- `journey.mjs`: one workspace per Engine, each with its own recording CLI proxy, operator key and separately
  invited administrator as the independent reader. `prompt` runs the CLI on a pseudo-terminal (`script`) and
  types the cancel key once the question is visible.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, observation)` is the
  pure verdict.

Expectations come from the approved spec and the CLI documentation (`packages import`: "shows the plan, asks
for confirmation (--yes to skip), then applies exactly that plan"). Readbacks are listed in
`qa/cli/qa14481/README.md`. The German persona, goal, setup, steps, criterion and readback of
`cli-knowledge-source-lifecycle` and `cli-package-transfer-and-reconcile-local-changes` are now English; the
"Signed v12.1.6" setup lines now name the subject under test, which is what the suite starts.

## Live result on main

`bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3: all four journeys pass,
with no missing or unexpected Engine-log request on either Engine and no process or database left behind.

## Tests

- `qa/runner/qa14481.test.mjs`: catalog registration and individual `--only` selection (AC-1..AC-5), English
  journey text, the 255/256-character names, pure verdicts and `exercise` against in-memory source and target
  Engines with one fault per criterion part (rename not shown or copied, source readable after delete; cancel
  installing, no prompt, unselected category, missing dependency, repeated import installing, conflict
  overwriting the local edit, workflow arriving published; number accepted, refusal recording an execution,
  another error code, Unicode lost, retry running twice; limit counted in bytes, 256 accepted, truncation,
  refusal changing name or bytes, another error code).
- `qa/runner/qa14481-prerequisites.test.ts`: the real `local.sh` prerequisite path writes a blocked receipt and
  exits 77 without object storage or PostgreSQL (edge case).

## Parts

One part.
