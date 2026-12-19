# QA-14472 design: automate 4 cli journeys

All changes stay under `qa/` (plus this note), as the spec requires.

## Starting point

The four journeys point at exploratory harnesses that cannot serve as a receipt
suite: `resume-and-names.mjs` (unicode download, reports `inconclusive`),
`package27/round2.mjs` and `round5.mjs` (offset windows, inventory; tied to the
package-27 engine-log correlation) and `lifecycle/journey.mjs` (expiring key,
synchronous CLI, setup through `cli init`). QA-10/QA-16 established the receipt
pattern in `qa/cli/workflow-operations/`: case modules with injected ports,
`abortCase` (assertion → `failed`, anything else → `blocked`) and the generic
`receipt.sh` wrapper (exit 77 with blocked verdicts without Docker).

## Design

- `boundaries.mjs` (new): four case functions with injected ports.
  - `runInventoryMaximumPage`: 101 inline fixture files; CLI `files list --limit 101`
    must exit non-zero with `bad_request` and no rows, the independent reader gets
    HTTP 400 `bad_request` without rows; CLI limit 100 returns exactly 100 IDs and a
    continuation with the remaining one; both pages equal the reader's pages and
    together the 101 fixture IDs. Runs first: the tenant holds only its files.
  - `runOffsetWindows`: one saved workflow run twice through the CLI; two adjacent
    half-open windows `[first, second)` and `[second, second+1s)` passed to
    `executions list` in UTC+05:45; the reader queries the equivalent UTC windows.
    Each window holds exactly one, matching execution on both channels, HTTP total 1.
  - `runExpiringKey`: the CLI issues a `workflow:read` key expiring in 12 s; CLI and an
    HTTP probe with that key work, then after the real expiry the CLI exits non-zero
    with an authentication diagnostic and HTTP returns 401; a fresh CLI-issued key
    restores CLI exit 0 and HTTP 200. One-time keys are withheld from receipts.
  - `runUnicodeDefaultDownload`: moved from `resume-and-names.mjs` (which now imports
    it); metadata and content are reread by the independent reader, and the default
    download must add exactly one file with the reader's filename and SHA-256.
- `journey.mjs`: scenario `boundaries` in receipt mode; a separate member identity
  (`independentReader`) and the `readback` port (every request recorded with
  `principal: independent-reader`); `probe` authenticates with exactly the given key.
- `journey.mjs` also allows workspace Egress for the operator key before any case
  (`qa/lib/workspace-egress.mjs`): since #1436 API-key file downloads follow the
  workspace Egress rule (default Ask = HTTP 409). #1569 added this call on a branch that
  never reached `main`; without it the unicode download readback got HTTP 409.
- `boundaries.sh` (new): delegates to `receipt.sh boundaries <evidence> <ids…>`.
- Catalog: suite `cli-workflow-boundaries` (receipt, linux-x64, browser, `main` and
  `release`), the four journeys `automated` with `source`
  `qa/cli/workflow-operations/boundaries.mjs` and a readback that states the checks.
  Criteria stay unchanged.
- Live runs in this job (signed main subject built by the runner, server-mode Engine on
  the job's PostgreSQL and S3 through `qa/lib/launcher.sh` functions, scratch script not
  committed): offset windows and expiring key passed in every run, unicode download in
  every run after the Egress setup (HTTP 409 before it); the
  inventory failed in 4 of 9 runs (the missing file always shared the last visible
  row's `created_at` millisecond) because `next_cursor` is the last row's millisecond
  `created_at` and the continuation uses `created_at < cursor`, so a file created in the
  same millisecond as the 100th row is skipped. That journey is `known-failing` with the
  defect in `reason`; the receipt records the missing IDs and their `created_at`.
  The registered suite itself needs Docker Compose; here it exits 77 with blocked verdicts.

## Tests

- `qa/runner/cli-boundaries.test.ts`: catalog registration, nightly and `--only`
  selection (AC-5), blocked receipt and exit 77 without Docker (edge case).
- `qa/runner/cli-boundaries-cases.test.mjs`: each case passes on a correct fake and
  fails on one fault per criterion (101 accepted on either channel, wrong code,
  missing or short continuation, duplicate tail, inclusive upper bound, ignored
  offset, key never expires, CLI exit zero, vague diagnostic, fresh key refused,
  decoded percent, ASCII-folded name, corrupt bytes, renamed stored file); an
  unreachable engine blocks.

## Parts

One part.
