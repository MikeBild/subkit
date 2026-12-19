# QA-14475 design

Automation stays under `qa/`, plus the German-text allowlist budget that
`.factory/rules.md` requires after a translation. No product code changes.

## Components and edges

One launcher suite `launcher-qa14475-cockpit` in `qa/cockpit/qa14475/` runs all three
journeys on one server-mode Engine, on the QA-14473/QA-14474 shell:

- `local.sh`: `qa/lib/launcher.sh` starts the signed Engine from the release pin on the
  Compose PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`. The QA-14473 readiness probes plus a Chromium check write
  one blocked verdict per selected journey and exit 77. The signed CLI is downloaded and
  checked (`qa_launcher_prepare_cli`) only when journey 1 is selected.
- `journey.mjs` (imperative shell): bootstraps the workspace once, then runs the selected
  journeys. Every HTTP call it makes itself is claimed in `attempt.json`; Cockpit steps run
  in a real Chromium session (API-key sign-in, CSRF token from `/v1/cockpit/bootstrap`).
- `cases.mjs` (functional core): the criteria texts and one pure verdict per journey
  (`judgeBriefing`, `judgeFeedback`, `judgeHealth`).
- `verify.py`: the shared `qa/lib/verify-log.py` check (claimed calls and executions must be
  in the Engine log; an unclaimed execution fails), except that requests from the Cockpit
  browser and the CLI are counted (`engine_log_unclaimed`) instead of being unexpected.

## Journeys and their independent read-back

1. `agent-briefing-two-repositories-retain-independent-domain-scope`: CLI profile in an
   `inventory` and a `research` git repository; an intake item and a proposal through the
   Intake API; MCP `search_knowledge` and both CLI briefings before confirmation; the human
   confirms in the Cockpit UI; HTTP reads the proposal and the confirmed source; MCP and both
   briefings again; `agent init --domains inventory,supply`; both briefings again.
2. `anonymous-feedback-retry-after-lost-acceptance`: documented `POST /v1/feedback/anonymous`
   with a synthetic contact and PNG; the client discards the first answer and repeats the
   exact payload; a second report with a new `client_request_id`. The operator reads the
   Inbox and the attachment through the Cockpit session and the item over HTTP, before and
   after the retry, and opens the item in the Cockpit.
3. `api-caller-sees-product-health-turn-false-when-authority-is-consumed`: a synthetic
   OIDC issuer and metered HTTP provider; two product callers. Health before approval,
   one-run approval through the Cockpit session, health, run and reopen the result, health
   through both callers, a second approval, health and a run through caller B, final health.
   The provider counts the requests independently.

## Tests (`qa/runner/qa14475.test.mjs`)

- AC-1..3/AC-4: every journey is `automated` in the suite, `--only` selects it alone.
- AC-1..3: each pure verdict passes the criterion and fails one fault per criterion part.
- Edge: without a database the suite exits 77 with a blocked verdict per selected journey.
- Read-back: `verify.py` passes claimed calls, is inconclusive for a missing one, fails an
  execution the journey did not start.
- Rules: the journey texts contain no German (the repository's own detector).

## Decisions

- The exploratory harnesses needed Docker; the launcher shell gives real verdicts in factory
  jobs on the job's PostgreSQL and S3.
- One Engine for the three journeys: product health runs last because it widens egress and
  adds a product bearer provider.
- Health is judged on the documented `ok` field of `GET /v1/health` (HTTP 200).
- `GET /v1/health` answers 404 (principal without a product) for about a second after the
  `products` setting is saved. The journey waits up to 20 s for the configuration to apply
  before its first reading and records the wait (`productConfiguredAfterMs`); it never waits
  for a health value.
- Three fresh Cockpit sessions from one address within a minute can meet the Engine's request
  limit, which tells the user to wait 60 seconds. The sign-in follows that instruction once
  and records it (`rateLimitedSignIns` in `browser-calls.json`).
