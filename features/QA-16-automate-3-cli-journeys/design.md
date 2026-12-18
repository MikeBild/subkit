# QA-16 design: automate 3 cli journeys

## Starting point

The three journeys already have case bodies in the exploratory CLI workflow
operations harness (`qa/cli/workflow-operations/`):

- `cli-deliver-two-distinct-named-documents-in-one-run` in `resume-and-names.mjs`
- `cli-download-binary-to-slow-pipeline-without-corruption` and
  `cli-download-invalid-destination-reports-recoverable-error` in `reject-and-recover.mjs`

Those batches report `inconclusive` for every failure and run unrelated cases,
so they cannot serve as a receipt suite. `cli-workflow-abort` (QA-10) shows the
receipt pattern: case functions in their own module, `abortCase` classifies an
assertion as `failed` and anything else as `blocked`, `abort.sh` writes blocked
receipts and exits 77 without Docker.

## Design

- `documents.mjs` (new): the three case bodies as exported functions
  (`runPairedDocuments`, `runSlowPipelineDownload`, `runInvalidDestinationDownload`)
  plus the `uploadVerified` helper. The exploratory batches import them, so their
  behaviour stays the same and there is one copy of each check.
- `journey.mjs`: the receipt mode covers the scenarios `abort` and `documents`
  (verdict classification, readback timeout as an assertion, exit code 77 only
  for blocked cases). The `documents` scenario runs the three cases.
- `receipt.sh` (new): the generic receipt wrapper (Docker prerequisite, blocked
  receipts, exit 77, fill in missing cases). `abort.sh` and the new
  `documents.sh` delegate to it with their scenario and case ids.
- Catalog: new suite `cli-workflow-documents` (receipt, linux-x64, browser,
  `main` and `release`), the three journeys `automated` with that suite.
  Journeys 1 and 3 get `given`, `action`, `expected`, `readback` and `source`
  that state the existing assertions; their criteria are sharpened, not weakened.
- Product defects #603 and #608 are fixed on `main` (commits 5d252606e and
  65151b45f), so the journeys start as `automated`. Live verdicts need the
  Docker-capable runner; this job has no Docker, so the suite reports `blocked`.

## Tests (`qa/runner/cli-documents*.test.*`)

- Plan selection: the suite selects all three cases and each one with `--only`.
- No Docker: `documents.sh` writes three blocked verdicts, a no-start teardown
  receipt and exits 77; `abort.sh` keeps its behaviour (existing test).
- Case functions with deterministic ports: pass on correct readback; fail on
  a rejected repeated input, swapped parts, a short/corrupted stream, progress
  text on stdout, a non-zero exit, a created invalid destination, a wrong retry
  hash, a changed server object and an unhandled crash trace.

## Parts

One part: everything above fits one run.
