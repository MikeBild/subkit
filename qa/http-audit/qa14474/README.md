# QA-14474 audit journeys

Launcher suite `launcher-qa14474-http-audit` (`qa/journeys/catalog.json`):

- `auditor-distinguishes-failed-and-successful-execution-completions`
- `auditor-finds-renamed-task-by-historical-unicode-name`

```sh
bun qa/runner/cli.ts run --target main --only auditor-finds-renamed-task-by-historical-unicode-name
```

`local.sh` starts a server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes
a blocked receipt per selected journey and exits 77.

`journey.mjs` creates two people: the fixture writer (the bootstrap owner) and a separately
invited administrator who performs every readback. `cases.mjs` holds the steps
(`exercise`, I/O through injected ports) and the pure verdict (`judge`).
`qa/mcp/qa5/verify.py` then checks every claimed HTTP call and execution against the Engine log.
