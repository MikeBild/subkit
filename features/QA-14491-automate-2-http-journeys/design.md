# QA-14491 design

All changes stay under `qa/` (plus this design note), as the approved scope requires.
One launcher suite `launcher-qa14491-http-catalog` in `qa/journeys/catalog.json`, harness in
`qa/http-catalog/qa14491/`, following the accepted QA-14488 launcher suite
(`qa/http-catalog/qa14488/`).

- `local.sh`: the QA-14488 launcher shell. It reuses the QA-14473 PostgreSQL and
  object-storage readiness probes (exit 77 and a blocked receipt per selected journey); the
  signed release pin, isolation and teardown stay with `qa/lib/launcher.sh`;
  `qa/mcp/qa5/verify.py` checks every claimed HTTP call against the Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine and creates two separate people: the bootstrap
  owner, who writes every fixture through a key of their own (`writer`), and a separately invited
  member (`reader`), the independent HTTP readback. Plaintext keys are redacted from receipts.
- `cases.mjs`: `exercise(index, ports)` does I/O only through the injected port `call` (a JSON
  request as a named principal that answers `{status, body}`) and records observations;
  `judge(index, actual)` is the pure verdict. Every judged readback runs as the reader.

Expectations come from the catalog criteria and the OpenAPI contract of `GET /v1/categories`
(`purpose`, `purpose_source` = `human | llm`, `revision`, `total`), `POST /v1/categories/{name}/rename`
(`to`, `purpose`, `aliases`, `preserve_purpose`, `expected_source_revision`,
`expected_target_revision`) and `/v1/intake/items` (`GET ?category=`, `GET /{id}`):

1. `category-purpose-preservation-survives-rename`: the writer collects one inbox item into a
   fresh category and saves a manual purpose on it (same-name edit); the reader sees that purpose
   with `purpose_source: human`. The writer renames the category to a new name with
   `preserve_purpose: true` and a different replacement purpose text. Expected: the rename answers
   200; the reader sees the new category with the original purpose (not the request text),
   `purpose_source: human` and total 1; the item reopens in the new category; the old name is no
   longer listed.
2. `category-reverse-rename-restores-original-name`: the writer collects one inbox item into a
   fresh category, renames it to an intermediate name, then renames the intermediate back to the
   original name (each with the revisions the reader saw). Expected: both renames answer 200; after
   the first the item reopens in the intermediate category; after the second the item reopens with
   the same ID in the original category, the original category is listed once with total 1,
   the intermediate name is not listed, and `GET /v1/intake/items?category=<original>` holds exactly
   the original item ID while the intermediate name holds none (no duplicate).

Unexpected errors fail; an unreachable Engine or a timeout blocks.

Tests: in-memory ports with one fault per documented behaviour, catalog registration and
individual selection (`qa/runner/qa14491.test.mjs`), and the blocked prerequisite guards of
`local.sh` (`qa/runner/qa14491-prerequisites.test.ts`). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` with the job's PostgreSQL and S3.

One part; it fits one run.
