# Journey runner

Runs the suites in `qa/journeys/catalog.json` against one subject, judges every journey and reports the result.

| Layer | Path | Role |
|---|---|---|
| Core | `core/` | Pure functions: catalog, plan, outcome, issue text, redaction, growth |
| Adapters | `adapters/` | Docker, files, `gh`, SoFaKit verification API, suite processes |
| App | `app/` | One suite end to end, publishing, growth |
| CLI | `cli.ts` | `subject`, `env`, `plan`, `run`, `summary`, `specs`, `features`, `grow`, `labels`, `retest-target` |

## Subjects

- `--target main` builds the engine image, CLI binaries and Clipper archive from the checkout and signs `SHA256SUMS` with a one-time key.
- Without Docker, as in factory jobs, `--target main` compiles the Linux engine and CLI binaries directly. Journeys that call `docker` exit `77` and report `blocked`. Launcher journeys use the database `journeys` on the PostgreSQL in `DATABASE_URL` when it runs on loopback.
- `--target vX.Y.Z` resolves the signed GitHub release.

`cli.ts env --subject <dir>` prints the environment every harness reads: `QA_SUBJECT`, `QA_RELEASE_PUBLIC_KEY` and a `PATH` whose `curl` shim serves the main build's release assets.

## Tiers

A journey may carry `"tier": "smoke" | "regression" | "full"` in the catalog. `run --tier <tier>` and `plan --tier <tier>` select the runnable journeys of that tier or a lower one: smoke ⊂ regression ⊂ full. A journey without a tier counts as `full`, so a run without `--tier` keeps its selection. With `--only`, the tier narrows the listed journeys or suites. A tier that selects no runnable journey exits with an error. Playwright and launcher suites run only the selected journeys; a receipt suite runs all of its cases.

## Feature specs

`features` checks `features/*/spec.md`, `features/INDEX.md`, every proof and the coverage of `packages/ui/contract/TARGET.md`; see [`features/README.md`](../../features/README.md).

## Journey contract

A suite is one command in the catalog. It must:

1. Start SubKit only from `qa/coverage/release-pin.json` and the subject's assets.
2. Isolate itself: its own Compose project from `QA_PROJECT`, ports from `SUBKIT_HOST_PORT`, `SUBKIT_DB_PORT` and `QA_FIXTURE_PORT`, its own keys.
3. Write one receipt with a verdict per journey id: `passed`, `failed` with `expected` and `actual`, or `blocked` with a reason.
4. Read every effect back through an independent channel.
5. Put screenshots, logs and traces into the evidence directory, named after the journey id.
6. Tear everything down and write `teardown.json`.
7. Exit `77` when the environment cannot run it.

A suite of `kind: "playwright"` runs `@playwright/test` specs. It gets the evidence directory as its argument and the selected journey ids in `QA_ONLY`, and its reporter writes `spec-results.json` through `core/playwright-receipt.ts`.

## Outcomes

| Outcome | Meaning | Effect |
|---|---|---|
| `passed` | Every journey passed with readback | Receipt to SoFaKit |
| `regression` | A journey observed a contract violation | Issue `found-by-qa`; critical and major go to the fixer |
| `blocked` | Environment, timeout or cleanup failed | Receipt with the last redacted log lines |
| `inconclusive` | No decisive observation | Receipt only |

Issues are deduplicated by journey and failure signature. A repeated failure comments on the open issue; a failure after a fix reopens it. Closing a `found-by-qa` issue as completed retests its journey.

## Historical Skills inventory coverage

The column toggle (#1355) and name sorting (#1354) are historical contracts for
signed `v14.9.2` at `8f1eaa8d8caf7671ab16fe754e8074979c65807a`. Their catalog
`releaseTarget` is enforced by the same selection function in planning and
execution, including explicit case requests and grouped suite requests. Current
main and other releases omit these cases while retaining the other inventory cases.
The current Skills table is tracked separately in #1356.

On a Docker-capable runner, replay both against the verified release:

```sh
bun qa/runner/cli.ts run --target v14.9.2 --only cockpit-skills-inventory-column-toggle-b,cockpit-skills-inventory-name-sort-b
```

The launcher still verifies release signatures and binary digests; target matching
alone is not signature verification. Inspect both individual attempts and the
suite receipt, including Engine-log correlation. The toggle must remove its
header and one cell per row, then restore them. A kind-only `plan --kind release`
has no resolved version identity and therefore does not select historical-only
cases. The workflow passes `plan --subject <prepared-directory>` so planning reads
validated tag and commit metadata from `subject-meta.json`. Nightly Desktop planning
resolves its separate release target instead of borrowing the main subject identity.
`run --suites` assigns suites to a shard; `--only` independently narrows their cases.
With both historical IDs, the Skills suite executes exactly those two cases; without
`--only`, the whole suite executes its six eligible cases on v14.9.2 (four on main).

Issue #1355 publication is split because the factory App cannot push workflow files.
Until the owner applies the PR's **Workflow patch for the owner**, only the two
manual/nightly workflow-step variants in `historical-cli.test.ts` are marked TODO.
Their full assertions remain intact and automatically run once the old kind-only
plan calls are replaced. Set `QA_REQUIRE_OWNER_WORKFLOW_PATCH=1` to run them against
the unpatched workflow and reproduce the failure. CLI selection tests always run.
Do not treat green checks with these TODOs as proof of hosted historical execution.
