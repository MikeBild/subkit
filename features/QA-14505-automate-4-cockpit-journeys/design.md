# QA-14505 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation frees (`.factory/rules.md`). No product code changes.

## Components and edges

One launcher suite, `launcher-qa14505-cockpit`, in `qa/cockpit/qa14505/` runs all four journeys on
one server-mode Engine. It follows the accepted QA-14489 cockpit suite:

- `local.sh` (shell): `qa/lib/launcher.sh` starts the signed Engine from `qa/coverage/release-pin.json`
  on the Compose PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`, isolates its runtime and tears it down. The QA-14473 readiness
  probes and a Chromium check write one blocked verdict per selected journey and exit 77. No CLI is
  needed.
- `journey.mjs` (imperative shell): bootstraps one synthetic workspace, invites the people each
  journey needs (each with an acting key and a separate read-back key), runs the selected journeys
  and writes `attempt.json`. Every HTTP call it makes is claimed there; Cockpit steps run in a fresh
  Chromium context per session (API-key sign-in).
- `cases.mjs` (functional core): the criteria and one pure verdict per journey
  (`judgeSignedOutLogin`, `judgeAccessibleAttribution`, `judgeCapacityRecovery`,
  `judgeClaimSelected`), plus `exposesCredit` and `chipFilenames`.
- Engine-log check: `qa/cockpit/qa14475/verify.py`, unchanged.

The journeys' catalog `source` now points at `qa/cockpit/qa14505/journey.mjs`. The catalog text of
journeys 3 and 4 is translated into English, keeping the meaning of every criterion.

## Journeys, expectations and the independent read-back

Expected behaviour comes from the catalog criteria, `cockpit-branding.en.md` (login stays with
SubKit; an accessible "powered by SubKit" attribution remains with your own branding; an optional
subtitle below the name) and `reference-files-results-signals.en.md` (at most 10 waiting files, one
more gets `409 composer_full`; newest first; `claim` takes `{conversation_id, ids?}`).

1. `branding-keeps-signed-out-login-at-product-default`: fresh signed-out login before (baseline) and
   after the owner saves a subtitle; the same login as server-rendered HTML over plain HTTP; a second
   administrator reads the saved subtitle back; a fresh signed-in member must display the subtitle.
2. `branding-preserve-accessible-attribution-after-customization`: the owner saves subtitle and
   palette; the second administrator reads both back and signs in fresh; the page's ARIA snapshot must
   contain "powered by SubKit" while the subtitle shows that branding is active.
3. `chat-composer-capacity-recovery-preserves-queue`: ten files staged, the eleventh refused with
   `409 composer_full`; the composer and the member's file inventory (read with the second key) must
   be unchanged. The oldest entry is removed in the Cockpit; the retried upload must be accepted, and
   HTTP and the reloaded Cockpit must list ten files with the new one first.
4. `chat-composer-claim-only-selected-files`: three files staged, two claimed in one claim; the
   second key must see exactly those two on the conversation and only the third in the composer; a
   fresh Cockpit session on the conversation must read the same attachments and show only the third
   chip.

A step that throws fails its journey with the step name; a setup failure blocks every selected
journey. Journeys 1 to 3 expose product defects on `main` and are registered `known-failing` with the
defect in `reason`; journey 4 passes and is `automated`.

## Tests

`qa/runner/qa14505.test.mjs`: catalog registration and `--only` selection per journey, English
catalog text that keeps the spec's criteria, one fault per checked behaviour for every verdict, and
the blocked environment (no database: exit 77 and one blocked verdict per selected journey). Live
proof: `bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3.

One part; it fits one run.
