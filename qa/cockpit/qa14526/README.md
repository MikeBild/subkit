# QA-14526 cockpit journeys

Launcher suite `launcher-qa14526-cockpit` (`qa/journeys/catalog.json`):

- `cli-stale-branding-logo-revision-preserves-local-copy`
- `cockpit-activate-and-reopen-setting`

```sh
bun qa/runner/cli.ts run --target main --only cli-stale-branding-logo-revision-preserves-local-copy
bun qa/runner/cli.ts run --target main --only cockpit-activate-and-reopen-setting
```

`local.sh` is the QA-14489 launcher shell. It starts one server-mode Engine from the release pin through
`qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright Chromium. A missing or unreachable dependency writes a
blocked verdict per selected journey and exits 77.

1. Stale logo: the owner publishes a logo, the signed CLI exports it, and the owner publishes another logo. The CLI then
   exports the obsolete and the current revision to the same file. Read back: the file's hash after each export, an
   invited member's own HTTP downloads, the status of every CLI request in the Engine log, and the logo in that member's
   installed Cockpit (the browser rail shows the workspace switcher instead of the logo).
2. Activated setting: the administrator opens **Settings** › **Advanced settings**, turns on `llm.context_1m` and saves; the
   Cockpit saves and activates a revision. A second administrator reads the value and the active revision over HTTP
   before the change, after the activation and after the Cockpit was reloaded.

`cases.mjs` holds the criteria and the pure verdicts. The Engine-log check is `qa/cockpit/qa14475/verify.py`: every HTTP
call the journey claims must be in the Engine log; Cockpit and CLI requests are counted.
