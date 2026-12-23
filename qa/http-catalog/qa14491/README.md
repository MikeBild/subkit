# QA-14491 catalog category rename journeys

Launcher suite `launcher-qa14491-http-catalog` (`qa/journeys/catalog.json`):

- `category-purpose-preservation-survives-rename`
- `category-reverse-rename-restores-original-name`

```sh
bun qa/runner/cli.ts run --target main --only category-purpose-preservation-survives-rename
bun qa/runner/cli.ts run --target main --only category-reverse-rename-restores-original-name
```

`local.sh` is the QA-14488 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner
derives it from a loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or
unreachable service writes a blocked receipt per selected journey and exits 77.

`journey.mjs` creates two people: the bootstrap owner, who writes every fixture through a key of
their own, and a separately invited member who reads categories and inbox items back. Plaintext
keys are redacted from the receipts. `cases.mjs` holds the steps (`exercise`, I/O through an
injected port) and the pure verdict (`judge`). `qa/mcp/qa5/verify.py` then checks every claimed
HTTP call against the Engine log.
