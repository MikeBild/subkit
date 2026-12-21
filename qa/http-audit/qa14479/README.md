# QA-14479 audit journeys

Launcher suite `launcher-qa14479-http-audit` (`qa/journeys/catalog.json`):

- `auditor-identifies-used-api-key-after-rotation`
- `auditor-partitions-events-at-exact-utc-cutoff`
- `auditor-reopens-original-execution-caller-after-member-deactivation`

```sh
bun qa/runner/cli.ts run --target main --only auditor-partitions-events-at-exact-utc-cutoff
```

`local.sh` is the QA-14474 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner
derives it from a loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or
unreachable service writes a blocked receipt per selected journey and exits 77.

`journey.mjs` creates two administrators: the bootstrap owner, who writes fixtures, issues keys
and deactivates people through a key of their own, and a separately invited auditor who performs
every judged readback. Plaintext keys and invitation tokens are redacted from the receipts.
`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict
(`judge`). `qa/mcp/qa5/verify.py` then checks every claimed HTTP call and execution against the
Engine log.
