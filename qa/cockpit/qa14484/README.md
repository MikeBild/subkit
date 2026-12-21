# QA-14484 cockpit journeys

Launcher suite `launcher-qa14484-cockpit` (`qa/journeys/catalog.json`):

- `app-operator-inspects-separate-deployments`
- `app-operator-restores-target-deployment-with-preview-continuity`
- `approval-delegate-existing-choice-gains-eligibility-after-role-change`

```sh
bun qa/runner/cli.ts run --target main --only app-operator-inspects-separate-deployments
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright Chromium; a missing or
unreachable dependency writes a blocked verdict per selected journey and exits 77. The signed
CLI is downloaded and checked only when an app-deployment journey is selected.

`journey.mjs` performs the steps and writes one observation per journey; `cases.mjs` holds the
criteria and the pure verdicts. The two app-deployment journeys share one fixture: a production
app `cedar-dispatch` and a preview app `cedar-dispatch-preview`, each with its own synthetic OIDC
caller, workflow, bucket and daily limit, both calling one loopback order receiver that records
every unit it serves. `ledger.mjs` reads the caller budget ledger for these two products in a
read-only transaction. The Engine-log check is `qa/cockpit/qa14475/verify.py`: every HTTP call
and execution the journey claims must be in the Engine log; Cockpit and CLI requests are counted.
