# QA-14489 design

Automation stays under `qa/`, plus the German-text allowlist budget that `.factory/rules.md`
requires after a translation. No product code changes.

## Components and edges

One launcher suite `launcher-qa14489-cockpit` in `qa/cockpit/qa14489/` runs all three journeys on
one server-mode Engine, on the QA-14475/QA-14484 shell:

- `local.sh`: `qa/lib/launcher.sh` starts the signed Engine from the release pin on the Compose
  PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`. The QA-14473 readiness probes plus a Chromium check write one
  blocked verdict per selected journey and exit 77. The signed CLI is downloaded and checked
  (`qa_launcher_prepare_cli`) only when the invitation journey is selected.
- `journey.mjs` (imperative shell): bootstraps one synthetic workspace, then runs the selected
  journeys. Every HTTP call it makes itself is claimed in `attempt.json`; Cockpit steps run in a
  real Chromium session (API-key sign-in), each in its own browser context.
- `cases.mjs` (functional core): the criteria texts and one pure verdict per journey
  (`judgeInvitation`, `judgeAuditLink`, `judgeBrandingDiscard`), plus the local time format the
  audit journey expects in a time zone.
- Engine-log check: `qa/cockpit/qa14475/verify.py` unchanged (claimed calls must be in the Engine
  log, Cockpit and CLI traffic is counted).

Each journey is ported from the earlier exploratory replay named in its catalog `source`
(`qa/notification-delegate/invitation.mjs`, `qa/cockpit-smoke/audit-persistence.mjs`,
`qa/exploratory/settings-preview/journey.mjs`) and its `source` now points at
`qa/cockpit/qa14489/journey.mjs`.

## Journeys and their independent read-back

1. `approval-owner-invite-and-activate-new-delegate`: a member author's scheduled workflow waits
   for approval; the administrator sees that decision in `GET /v1/attention`. In Settings, Setup
   (Cockpit) the administrator names an unknown teammate's email as delegate; the Cockpit prepares
   an invitation link. A fresh browser opens the unused link (join instructions). HTTP then shows
   the same decision still with the administrator (`waiting_on: null`), the setup invitation
   `pending` and the delegate not yet able to approve. The invited person joins with the signed
   Linux CLI (`subkit join --invite`); `whoami` with the key the CLI saved names a Member of the
   same workspace. The administrator reopens Setup in a fresh session. HTTP shows the same setup
   `updated_at`, the delegate eligible (`can_approve: true`, `member`), the same attention item
   waiting on the new member, who sees it with their own key. A fresh browser that opens the
   consumed link gets the "gone" view (`invite_already_redeemed`) and the item keeps its routing.
2. `auditor-reopen-filtered-event-across-timezones`: an auditor (Member with a custom
   `audit:read` role) and three seeded events (`workflow.created` as control, `schedule.created`
   and `settings.changed` as decisions), each read back over HTTP list and detail. Two rounds
   (UTC → Tokyo, Tokyo → UTC): the auditor sets the minute range and the Decisions scope in the
   Cockpit, takes the normal link (share control, else the address bar), opens the schedule event,
   then loads the link in a fresh session in the same zone and in the other zone, loads the event
   link, and finally applies a later range in the other zone. Each read records the Cockpit
   request (`ts_from`, `ts_to`, `action`) and what the page shows. The journey waits until the
   range lies in the past before the first browser read, so its own sign-ins cannot enter it.
3. `branding-discard-unpublished-unicode-preview`: the administrator types a Unicode subtitle
   (accented Latin, Japanese, Greek and a symbol) into the subtitle in Settings, Workspace (Cockpit) and reads the local
   preview. A second administrator reads `GET /v1/tenant/branding` with their own key before,
   during the draft and after the editor reload; the reloaded field shows the saved subtitle and
   the browser sent no branding write.

## Tests (`qa/runner/qa14489.test.mjs`)

- AC-1..3/AC-4: every journey is `automated` in the suite, `--only` selects it alone.
- AC-1..3: each pure verdict passes the criterion and fails one fault per criterion part.
- Edge: without a database the suite exits 77 with a blocked verdict per selected journey.
- Rules: the journey texts contain no German (the repository's own detector), the criteria equal
  the spec's.

## Decisions

- One Engine for the three journeys; they share one workspace and run in catalog order.
- The audit journey keeps both rounds of its source replay; with fresh sessions per read it
  relies on the shared sign-in helper that waits out the documented request limit once.
- The Unicode draft (`cases.mjs`) carries no German characters, so the harness stays outside the
  German-text allowlist; the catalog readback no longer quotes the German draft of the source replay.
