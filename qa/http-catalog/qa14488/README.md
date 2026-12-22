# QA-14488 branding and catalog category journeys

Launcher suite `launcher-qa14488-http-catalog` (`qa/journeys/catalog.json`):

- `branding-administrator-rejects-over-limit-pixel-count`
- `catalog-category-open-intake-counters-track-review-transition`
- `category-alias-normalization-collapses-equivalent-labels`
- `category-last-member-removal-invalidates-edit`

```sh
bun qa/runner/cli.ts run --target main --only category-last-member-removal-invalidates-edit
```

`local.sh` is the QA-14483 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner
derives it from a loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or
unreachable service writes a blocked receipt per selected journey and exits 77.

`journey.mjs` creates three people: the bootstrap owner, who writes every fixture through a key of
their own, a separately invited administrator who reads branding back, and a separately invited
member who reads categories and inbox items back. Plaintext keys are redacted from the receipts.
`cases.mjs` holds the steps (`exercise`, I/O through injected ports), the pure verdict (`judge`) and
the in-process PNG fixture (`png`). `qa/mcp/qa5/verify.py` then checks every claimed HTTP call
against the Engine log.
