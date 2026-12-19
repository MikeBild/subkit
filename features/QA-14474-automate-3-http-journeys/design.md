# QA-14474 design

Automation stays under `qa/`, plus the German-text allowlist budget that
`.factory/rules.md` requires after a translation. No product code changes.

## Components and edges

- **Journey 1 `appointment-select-later-dst-fold`**: the QA-18 wrapper
  `qa/business-data/decisions.sh <journey-id> <evidence>` accepts this id as well.
  It checks Docker with Compose, Chromium and Playwright before provisioning
  (blocked receipt, `teardown.json`, exit 77), selects the goal through
  `QA_BUSINESS_ONLY` and runs `run.sh decisions` (signed release, Cockpit approval,
  unqualified input rejected, later instance approved, persisted readback,
  independent consumer). Suite `business-data-appointment-dst-fold`.
- **Journeys 2 and 3** (`auditor-distinguishes-failed-and-successful-execution-completions`,
  `auditor-finds-renamed-task-by-historical-unicode-name`): one launcher suite
  `launcher-qa14474-http-audit` in `qa/http-audit/qa14474/`, on the QA-14473 shell:
  `qa/lib/launcher.sh` starts a server-mode Engine from the release pin on the
  Compose PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`; the QA-14473 readiness probes block with exit 77
  and a receipt per selected journey; `qa/mcp/qa5/verify.py` checks every claimed
  HTTP call and execution against the Engine log.

## Core

- `decision-goals.mjs`: `foldCriterion` pins the literal values of the criterion
  (01:30 New York at UTC−05:00, 06:30 UTC, 23:30 Phoenix on 31 October at UTC−07:00).
  The independent consumer checks them next to the Python zoneinfo oracle.
- `qa14474/cases.mjs`: `exercise(index, ports)` does I/O only through
  `ports.request(path, {as})` (principal `writer` or `auditor`) and `ports.wait`;
  `judge(index, observation)` is the pure verdict.
  - Journey 2: the writer launches a succeeding and a throwing draft execution. The
    auditor (a separately invited administrator) reads `execution.completed` audit
    rows with `result=error` and `result=success`, then opens both execution details.
    Passed only when the error filter returns exactly the failure, the success filter
    exactly the control, and the details keep `failed` and `succeeded`.
  - Journey 3: the writer creates `Révision 東京 100%_Nord` and the control
    `Révision 東京 100XXNord` (it differs only where `%` and `_` would act as
    wildcards), then renames the task. The auditor searches
    `/v1/audit-log/resources` by former name (before and after the rename), new name,
    stable ID and control name, and opens the creation entry by its ID. Passed only
    when each search returns exactly the expected task.
- `qa14474/journey.mjs`: bootstrap, the two people and keys (redacted from receipts),
  `attempt.json` with HTTP calls and claimed executions.

## Tests (`qa/runner/qa14474.test.mjs`)

- AC-1..3/AC-4: every journey is `automated` in a catalog suite that `--only` selects.
- AC-1: literal fold values; the consumer refuses the earlier instance and a wrong
  recipient offset; selection keeps only the fold goal.
- AC-2/AC-3: `judge` with one fault per criterion part; `exercise` against an
  in-memory Engine (principals per call, a leaking error filter fails).
- Edge: the fold suite without Docker exits 77 with a blocked receipt.
- Rules: the journey texts contain no German (the repository's own detector).

## Decisions

- The fixture name uses a non-German accent (as QA-14472 did), so the new harness
  adds no German-text budget; the criterion needs Unicode, `%` and `_`.
- The audit journeys run without Docker on the job's PostgreSQL and S3 and therefore
  give real verdicts here; the fold journey needs Docker and Chromium and reports
  `blocked` in factory jobs.
