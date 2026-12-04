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

## Native input and preference journeys

On Apple Silicon macOS with Accessibility access, use the exact signed release tag
resolved for the nightly run (the historical v12.1.6 setup is not a fixed target):

```sh
bun qa/runner/cli.ts run --target vX.Y.Z --platform macos-arm64 --only desktop-correct-malformed-invitation-input
bun qa/runner/cli.ts run --target vX.Y.Z --platform macos-arm64 --only desktop-language-persists
```

The local suite verifies and installs that release's DMG, records its tag and SHA-256
in `desktop-subject.json`, runs each case with a disposable profile, and removes the
locally copied bundle (a verified bundle supplied by the hosted workflow is retained). Each case writes its own `nightly/<id>/result.json` with native
observations. The language case uses a second process on the same profile and
restores the original observed selection. Unsupported hosts return 77; a missing
native capability is not a product failure.

Desktop receipts retain driver assertions with separate expected values, observed
values and observation channels. Steps that were not reached are marked `not_run`.
The uploaded `receipts.json` includes the native case verdicts and the actual
`desktop-subject.json` identity (release tag, DMG SHA-256 and product commit).
Local runs refuse to launch while Desktop is already running. Cleanup signals only
processes launched by the runner; an updater relaunch outside that ownership must
be closed before another phase can start. Browsers opened through LaunchServices
remain part of the user's session; browsers explicitly spawned by the harness are
tracked and stopped on completion or failure.
