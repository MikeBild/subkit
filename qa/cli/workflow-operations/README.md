# CLI workflow receipt journeys

## Abort

The `cli-workflow-abort` receipt suite runs the two abort cases in `abort.mjs`
through the signed CLI. `journey.mjs` supplies synthetic workflows, browser
approval and independent HTTP readback; the loopback receiver records dispatch.
The original exploratory batches reuse the same case functions.

Run either registered journey with:

```sh
bun qa/runner/cli.ts run --target main --only cli-abort-running-workflow-retains-completed-checkpoint
bun qa/runner/cli.ts run --target main --only cli-abort-terminal-run-preserves-final-output
```

Receipt suites execute all their cases; the runner reports the requested case.
`abort.sh` and `documents.sh` call `receipt.sh <scenario> <evidence> <case-id>...`, which
delegates signature checks and isolated storage/engine teardown to
`qa/exploratory/installed-cockpit-positive/run.sh`. It uses the runner's resolved
subject, Compose project, ports and browser paths. Each runner invocation assigns
a distinct Compose project. The signed binary version is compared with the
resolved subject version; revision tags and signature/digest checks remain intact.
The shared launcher explicitly enables mock responses for its synthetic production
fixture; the separate OpenAI fixture branch retains its own provider configuration.
No installed product is used.

The running case holds an outbound request, aborts through the CLI, releases the
receiver, then reads execution state and steps through HTTP. It checks that the
completed checkpoint retains its pre-abort output and succeeded status, requires
the held step to be aborted, and observes no follow-on dispatch over
600 ms after the CLI finishes. The terminal case reads status, final report and
finish time before and after the abort attempt. It requires a successfully launched
CLI to refuse the finished run and rejects abort-success text even alongside a
nonzero exit and other diagnostics.

Each case writes a named JSON evidence file and a verdict in `spec-results.json`.
Assertions produce failed verdicts with expected and actual observations.
Unavailable Docker Compose exits 77 with blocked receipts and a no-start teardown
receipt. The runner retains only blocked diagnostics from exit-77 receipt suites;
that exit cannot establish a product pass or failure.

Tests under `qa/runner/cli-abort*` exercise both case functions with deterministic
HTTP/CLI responses, lost checkpoints, extra dispatch, changed output, false abort
confirmation, selection and unavailable Docker. Live product verdicts still
require the Docker-capable journey runner.

## Documents

The `cli-workflow-documents` receipt suite (`documents.sh`) runs the three case
functions in `documents.mjs` through the signed CLI:

```sh
bun qa/runner/cli.ts run --target main --only cli-deliver-two-distinct-named-documents-in-one-run
bun qa/runner/cli.ts run --target main --only cli-download-binary-to-slow-pipeline-without-corruption
bun qa/runner/cli.ts run --target main --only cli-download-invalid-destination-reports-recoverable-error
```

- Two named documents: one `workflows run` with two repeated `--input-file`
  options. HTTP must show exactly one succeeded execution with distinct order and
  receipt files; the loopback receiver must see each part with its source SHA-256.
  When the CLI refuses, the case records the reversed order and an HTTP control
  run as evidence and fails.
- Slow pipeline: a 4 MiB + 17 byte binary, uploaded and reread over HTTP, is
  downloaded with `--output -` into a consumer that pauses 15 ms per chunk. The
  stream must match the source size and SHA-256 exactly (no progress text) and
  the CLI must exit zero.
- Invalid destination: a download below a missing directory must exit non-zero
  with a missing-path message, no crash trace and no file; a retry to a valid
  path must exit zero with the exact bytes, and the file metadata over HTTP must
  stay unchanged.

The exploratory `resume-and-names` and `reject-and-recover` batches call the same
functions. Tests under `qa/runner/cli-documents*` exercise each case with
deterministic CLI, stream and HTTP fakes and check the blocked receipt without Docker.

## Boundaries

The `cli-workflow-boundaries` receipt suite (`boundaries.sh`) runs the four case
functions in `boundaries.mjs` through the signed CLI. Every readback goes over HTTP
as a separate member identity (`principal: independent-reader` in the receipt):

```sh
bun qa/runner/cli.ts run --target main --only cli-file-inventory-recovers-at-maximum-page-size
bun qa/runner/cli.ts run --target main --only cli-execution-window-partitions-offset-boundary
bun qa/runner/cli.ts run --target main --only cli-expiring-key-recover-scheduled-caller
bun qa/runner/cli.ts run --target main --only cli-download-uses-original-unicode-filename-by-default
```

- Maximum page: with 101 fixture files, `files list --limit 101` and HTTP `limit=101`
  must be refused with `bad_request` and no rows; limit 100 returns exactly 100 IDs and
  its continuation the remaining one, identical to the reader's pages. It runs first, so
  the tenant holds only its own files. Known failing: the continuation cursor is the last
  row's millisecond `created_at`, so a file created in the same millisecond is skipped;
  the receipt lists the missing IDs with their `created_at`.
- Offset windows: two CLI runs of one saved workflow; `executions list` with adjacent
  UTC+05:45 windows `[first, second)` and `[second, second + 1 s)` must each list exactly
  one execution, matching the reader's equivalent UTC windows (total one).
- Expiring key: a CLI-issued key expiring after 12 s works on the CLI and over HTTP,
  fails after its real expiry (CLI non-zero with an authentication diagnostic, HTTP 401),
  and a fresh key restores both. One-time keys never reach the receipt.
- Unicode default download: the stored name `Réception 50%25_日本語.csv` and its bytes are
  reread by the reader; `files download <id>` without `--output` must add exactly that
  file with the same SHA-256. The exploratory `resume-and-names` batch calls the same case.

All scenarios allow workspace Egress for the operator key first: API-key file downloads
follow that rule (default Ask = HTTP 409).

Tests under `qa/runner/cli-boundaries*` exercise each case with deterministic fakes
and check the blocked receipt without Docker.
