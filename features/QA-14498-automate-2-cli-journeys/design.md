# QA-14498 design

All changes stay under `qa/` (plus this note). One launcher suite `launcher-qa14498-cli` in
`qa/journeys/catalog.json`, harness in `qa/cli/qa14498/`, following the QA-14497 cli launcher
(`qa/cli/qa14497/`). The older sources the catalog pointed at stay as they are:
`qa/cli/lifecycle/journey.mjs` reads back with the CLI caller's own key and `qa/cli/package27/round4.mjs`
needs the package-27 browser round; their checks are reused as the expectations below, against a real
Engine with a separately invited reader.

- `local.sh`: the QA-14497 launcher shell (PostgreSQL and object-storage readiness, exit 77 with a
  blocked receipt per selected journey, release pin, `qa_launcher_prepare_cli` for the signed CLI,
  teardown through `qa/lib/launcher.sh`, Engine-log check through `qa/mcp/qa5/verify.py`).
- `journey.mjs`: bootstraps a server-mode Engine. The owner (administrator) acts through the signed CLI
  behind a recording loopback proxy that claims every CLI request; stdin carries a value only when a
  case passes one. A separately invited administrator is the independent HTTP reader.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is
  the pure verdict.

Expectations (catalog criteria, `subkit vault reveal` "Every reveal is recorded in the audit log",
`reference-files-results-signals.en.md` "Markdown result of a run"):

1. Vault reveal: masked metadata (CLI add output and the reader's HTTP metadata carry no value); an
   unconfirmed reveal exits non-zero, prints nothing secret, sends no reveal request and adds no reveal
   to item activity or the audit log; the confirmed reveal prints the value and adds exactly one reveal
   in both, the same event (same ID), for the CLI caller's user and API key, result success, stamped
   within the reveal call.
2. Declared Markdown: a succeeded run whose output carries both a declared `text/markdown` field and
   `result_markdown` stores the declared field as `result_markdown` (not truncated), read by the
   separate reader over HTTP and through `executions result --json`.

## Tests

- `qa/runner/qa14498.test.mjs`: catalog registration and `--only` selection (AC-1..AC-3), English
  journey text, and `exercise` + `judge` against in-memory ports with one fault per criterion part.
- `qa/runner/qa14498-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a
  blocked receipt and exits 77 (edge case).

## Parts

One part.
