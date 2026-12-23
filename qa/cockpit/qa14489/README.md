# QA-14489 cockpit journeys

Launcher suite `launcher-qa14489-cockpit` (`qa/journeys/catalog.json`):

- `approval-owner-invite-and-activate-new-delegate`
- `auditor-reopen-filtered-event-across-timezones`
- `branding-discard-unpublished-unicode-preview`

```sh
bun qa/runner/cli.ts run --target main --only auditor-reopen-filtered-event-across-timezones
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright Chromium; a missing or
unreachable dependency writes a blocked verdict per selected journey and exits 77. The signed
CLI is downloaded and checked only when the invitation journey is selected: the invited person
joins with `subkit join --invite`.

`journey.mjs` performs the steps and writes one observation per journey; `cases.mjs` holds the
criteria and the pure verdicts. The audit journey seeds three events (a workflow as control, a
schedule and a log-level change as decisions; the level is raised, never lowered, so the Engine
request log stays complete) and replays its link in fresh sessions in UTC and Asia/Tokyo. The
branding journey reads the saved branding with a second administrator's key. The Engine-log
check is `qa/cockpit/qa14475/verify.py`: every HTTP call the journey claims must be in the Engine
log; Cockpit and CLI requests are counted.
