# Journey runner

Runs the suites in `qa/journeys/catalog.json` against one subject, judges every journey and reports the result.

| Layer | Path | Role |
|---|---|---|
| Core | `core/` | Pure functions: catalog, plan, outcome, issue text, redaction, growth |
| Adapters | `adapters/` | Docker, files, `gh`, SoFaKit verification API, suite processes |
| App | `app/` | One suite end to end, publishing, growth |
| CLI | `cli.ts` | `subject`, `env`, `plan`, `run`, `summary`, `specs`, `grow`, `labels`, `retest-target` |

## Subjects

- `--target main` builds the engine image, CLI binaries and Clipper archive from the checkout and signs `SHA256SUMS` with a one-time key.
- Without Docker, as in factory jobs, `--target main` compiles the Linux engine and CLI binaries directly. Journeys that call `docker` exit `77` and report `blocked`. Launcher journeys use the database `journeys` on the PostgreSQL in `DATABASE_URL` when it runs on loopback.
- `--target vX.Y.Z` resolves the signed GitHub release.

`cli.ts env --subject <dir>` prints the environment every harness reads: `QA_SUBJECT`, `QA_RELEASE_PUBLIC_KEY` and a `PATH` whose `curl` shim serves the main build's release assets.

## Journey contract

A suite is one command in the catalog. It must:

1. Start SubKit only from `qa/coverage/release-pin.json` and the subject's assets.
2. Isolate itself: its own Compose project from `QA_PROJECT`, ports from `SUBKIT_HOST_PORT`, `SUBKIT_DB_PORT` and `QA_FIXTURE_PORT`, its own keys.
3. Write one receipt with a verdict per journey id: `passed`, `failed` with `expected` and `actual`, or `blocked` with a reason.
4. Read every effect back through an independent channel.
5. Put screenshots, logs and traces into the evidence directory, named after the journey id.
6. Tear everything down and write `teardown.json`.
7. Exit `77` when the environment cannot run it.

## Outcomes

| Outcome | Meaning | Effect |
|---|---|---|
| `passed` | Every journey passed with readback | Receipt to SoFaKit |
| `regression` | A journey observed a contract violation | Issue `found-by-qa`; critical and major go to the fixer |
| `blocked` | Environment, timeout or cleanup failed | Receipt with the last redacted log lines |
| `inconclusive` | No decisive observation | Receipt only |

Issues are deduplicated by journey and failure signature. A repeated failure comments on the open issue; a failure after a fix reopens it. Closing a `found-by-qa` issue as completed retests its journey.
