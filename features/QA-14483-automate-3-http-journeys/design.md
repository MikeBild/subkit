# QA-14483 design

All changes stay under `qa/` (plus this design note and the German-text budget the repository
rules require when a German journey is translated). No product code changes.

## Suites

| Journey | Suite | Harness |
| --- | --- | --- |
| `auditor-scopes-mixed-resource-category-to-selected-types` | `launcher-qa14483-http-audit` (launcher) | `qa/http-audit/qa14483/` |
| `auditor-traces-api-origin-through-queue-execution` | `launcher-qa14483-http-audit` (launcher) | `qa/http-audit/qa14483/` |
| `berlin-booking-cutoff` | `business-data-berlin-booking-cutoff` (receipt) | `qa/business-data/decisions.sh berlin-booking-cutoff` |

### Audit launcher (`qa/http-audit/qa14483/`)

The QA-14479 launcher: `local.sh` with the PostgreSQL and object-storage readiness probes (exit 77
and a blocked receipt per selected journey), release pin, isolation and teardown through
`qa/lib/launcher.sh`, and the Engine request-log check `qa/mcp/qa5/verify.py`.

`journey.mjs` bootstraps a server-mode Engine; the owner writes fixtures through a person key of
their own, a separately invited administrator (the auditor) performs every judged readback. A
fourth port, `session`, signs the owner in through the product's API-key login form (HTML form,
cookie, CSRF token from `/v1/cockpit/bootstrap`); the execution-authority grant is a human-browser
operation. Every HTTP call, including the login form, is recorded for the Engine-log check.
`cases.mjs`: `exercise(index, ports)` does I/O only through injected ports, `judge(index, seen)`
is the pure verdict.

Expectations come from the catalog criteria and the published audit contract
(`resource_types` comma list, `origin_source` / `execution_source` filters and entry fields,
`async: true` → `202 queued` in the REST guide):

1. Mixed types: a fresh administrator (the actor) creates two tasks, rotates their own API key
   and, with the replacement key, creates a control user. The auditor polls the audit list for
   that actor until all four entries exist, opens each entry detail and derives the window
   `[earliest ts, latest ts + 1 ms)`. Within actor and window, the unfiltered list must contain the
   control user entry; `resource_types=task,api_key` must return exactly the unfiltered rows whose
   type is `task` or `api_key` (both task creations and the rotation among them), and never the
   control entry.
2. Queue origin: the owner saves a draft, grants it in a signed-in session, runs it once
   synchronously (control) and once with `async: true` (target, `202 queued`). The auditor reopens
   the target run until it is terminal (`succeeded`), lists `execution.completed` for the workflow,
   and opens both entry details. The target must read `origin_source: api`,
   `execution_source: queue`; the control `execution_source: api`; the combined filter
   `origin_source=api&execution_source=queue` must return only the target entry.

Unexpected HTTP errors fail the case; an Engine that cannot be bootstrapped blocks it.

### Berlin booking cutoff

The case already exists as a baseline goal in `qa/business-data/journeys.mjs` (versioned draft,
browser approval in a signed-in Cockpit page, saved run, execution and step read by ID). The
QA-14474 wrapper `decisions.sh` learns a second mode: `berlin-booking-cutoff` runs
`run.sh` in its default (baseline) mode with `QA_BUSINESS_ONLY` selecting the one goal. The goal
gains an independent consumer (`qa/business-data/berlin-cutoff.mjs`): the persisted instant must
equal the literal criterion `2024-10-27T00:30:00Z`, and an `Intl` Europe/Berlin oracle (not the
product's `sk.date`) must show it as 02:30 at UTC+02:00 while the instant one hour later is also
02:30, at UTC+01:00, so the result is the earlier of the two occurrences.

The suite needs Docker Compose, Chromium and Playwright; without them `decisions.sh` writes a
blocked receipt and exits 77 (the factory job has no Docker, so the pass is proven on the Docker
runner).

## Catalog

All three journeys: `status: automated`, `suite` set, ids in the suite's `cases`, German text
(goal, readback, persona, action, channel, criterion) translated to English, journey pages
regenerated with `bun qa/runner/cli.ts specs`, German-text budget lowered.

## Tests

`qa/runner/qa14483.test.mjs`: catalog registration and `--only` selection for each id, English
text, pure verdicts with one fault per criterion part, `exercise` against an in-memory Engine with
injected faults (type filter ignored, control leaking in, queue source lost, control marked queue),
the Berlin oracle and consumer (earlier vs later occurrence), and the blocked Docker path of the
Berlin suite. `qa/runner/qa14483-prerequisites.test.ts`: the blocked prerequisite guards of
`local.sh`. Live proof: `bun qa/runner/cli.ts run --target main --only <id>` for each id with the
job's PostgreSQL and S3.

One run; no part plan needed.
