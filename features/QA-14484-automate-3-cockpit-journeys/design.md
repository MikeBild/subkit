# QA-14484 design

Automation stays under `qa/`, plus the German-text allowlist budget that `.factory/rules.md`
requires after a translation. No product code changes.

## Components and edges

One launcher suite `launcher-qa14484-cockpit` in `qa/cockpit/qa14484/` runs all three journeys on
one server-mode Engine, on the QA-14475 shell:

- `local.sh`: `qa/lib/launcher.sh` starts the signed Engine from the release pin on the Compose
  PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`. The QA-14473 readiness probes plus a Chromium check write one
  blocked verdict per selected journey and exit 77. The signed CLI is downloaded and checked
  (`qa_launcher_prepare_cli`) only when an app-deployment journey is selected.
- `journey.mjs` (imperative shell): bootstraps the workspace once, then runs the selected
  journeys. Every HTTP call it makes itself is claimed in `attempt.json`; Cockpit steps run in a
  real Chromium session (API-key sign-in, CSRF token from `/v1/cockpit/bootstrap`).
- `cases.mjs` (functional core): the criteria texts and one pure verdict per journey
  (`judgeInspection`, `judgeRestore`, `judgeDelegate`).
- `ledger.mjs`: read-only (`BEGIN READ ONLY`) query of `subkit.caller_budget_units`, scoped to the
  two product IDs of the fixture, run with Bun on `QA_DATABASE_URL`.
- Engine-log check: `qa/cockpit/qa14475/verify.py` unchanged (claimed calls and executions must
  be in the log, an unclaimed execution fails, Cockpit and CLI traffic is counted).

## Journeys and their independent read-back

Journeys 1 and 2 share one fixture (`deployApps`, built once when either is selected), taken from
`qa/exploratory/app-lifecycle`: a preview app `cedar-dispatch-preview` (bucket `cedar-preview`,
limit 12) deployed first, then the production app `cedar-dispatch` (bucket `cedar-baseline`,
limit 9). Each has its own ES256 OIDC bearer provider and synthetic caller, its own workflow and a
Cockpit approval; a loopback order receiver records each unit it serves. One initial run each.

1. `app-operator-inspects-separate-deployments`: the signed CLI (`apps list`, `apps show`,
   `users list --app`) against `GET /v1/apps`, `GET /v1/apps/{id}`,
   `GET /v1/identity/users?product_id=`, each caller's own `GET /v1/budget`, the ledger and the
   Cockpit apps table (Settings, People, Apps). Per app: CLI detail equals HTTP, one caller who is
   the HTTP caller, exactly its own workflow, ready with every check passing, 1 consumed and 0
   reserved units out of its own limit, one committed ledger unit in its own bucket charged to its
   caller; the two apps have different callers.
2. `app-operator-restores-target-deployment-with-preview-continuity`: production gets a newer
   `updated` version, approved and run once. The human revokes it in the workflow's Approvals
   section (Cockpit); production is refused (403) without reaching the receiver while the preview
   runs. Only the production provider and product settings are removed; production gets 401
   while the preview runs. The original version is restored through `workflows history` and
   `workflows restore` (signed CLI), the settings are deployed again, the restored version is
   refused before approval (403), approved, and the same caller gets the `baseline` result. The
   preview runs again on its first version. Executions, receiver receipts and committed ledger
   units must agree (seven each).
3. `approval-delegate-existing-choice-gains-eligibility-after-role-change`, taken from
   `qa/notification-delegate`: a member requester, an end-user delegate and an administrator
   (invited and redeemed over HTTP). The requester's scheduled workflow waits for approval. The
   requester saves the delegate in Settings, Setup (Cockpit); HTTP shows `can_approve: false` and
   the attention item `waiting_on: null`. The administrator makes the delegate a Member in
   People (Cockpit). The same attention item, read over HTTP by the requester and the delegate,
   then waits on the delegate, and the setup's `updated_at` is unchanged.

## Tests (`qa/runner/qa14484.test.mjs`)

- AC-1..3/AC-4: every journey is `automated` in the suite, `--only` selects it alone.
- AC-1..3: each pure verdict passes the criterion and fails one fault per criterion part.
- Edge: without a database the suite exits 77 with a blocked verdict per selected journey.
- Read-back: the ledger query stays read-only and scoped to the fixture's products.
- Rules: the journey texts contain no German (the repository's own detector).

## Decisions

- One Engine for the three journeys; journey 1 runs before journey 2, which changes the shared
  fixture. Selecting journey 2 alone still builds the fixture and its two initial runs.
- The product configuration reaches the product routes shortly after the settings PUT. The
  journey waits up to 20 s for the caller's `GET /v1/budget` to stop or start answering 401 and
  records the wait (`configuredAfterMs`, `removalAppliedAfterMs`, `redeployedAfterMs`); it never
  waits for a budget value.
- The ledger is read through the database (the business record), not through HTTP, so usage is
  confirmed by a channel independent of the API that reports it.
- Push delivery and its timing stay out of journey 3, as its catalog entry says.
