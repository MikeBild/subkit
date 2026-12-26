# QA-14495 design

Scope follows the binding answer on #1717 (option 3): only journey 1,
`cli-share-existing-file-with-second-owner` (AC-1, AC-3), is automated. Journey 2,
`cli-vault-attach-documented-comma-separated-headers`, and AC-2 are dropped; journey 2 stays unchanged
in the catalog. The spec text is not edited.

All changes stay under `qa/` plus this note. One launcher suite `launcher-qa14495-cli` in
`qa/journeys/catalog.json`, harness in `qa/cli/qa14495/`, following the QA-14492 cli launcher. The
draft check in `qa/cli/workflow-operations/journey.mjs` needs Docker Compose and read back with the
CLI caller's own key; it stays as it is for its other checks.

- `local.sh`: the QA-14492 launcher shell (PostgreSQL and object-storage readiness probes, exit 77
  with a blocked receipt per selected journey, `qa_launcher_prepare_cli` for the signed CLI). Release
  pin, isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the
  Engine request log.
- `journey.mjs`: bootstraps a server-mode Engine; the owner uses the signed CLI behind a recording
  proxy; a separately invited administrator is the independent HTTP reader. A loopback endpoint is
  the connectors' base URL.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is
  the pure verdict.

Expectation, from the catalog criterion and the CLI help (`files upload --link-to`: "After upload,
link the file to <resource_type>:<id>"; `files link <fid> --to`: "Attach a file to an owning
resource"):

1. The owner creates two real `http` connectors. The reader records the tenant inventory.
2. `files upload <binary> --link-to connector:<first> --json` stores the document (NUL, CR/LF and
   0xFF bytes). Before the link the reader sees the file under the first owner only.
3. `files link <fid> --to connector:<second>` links the existing file.
4. Reader readback over HTTP: both `GET /v1/files?linked_to=connector:<…>` list exactly that file
   ID; the tenant inventory gained exactly one object and holds one object for the document; the
   metadata and the downloaded `GET /v1/files/<fid>/content` have the original size and SHA-256.
   The link command must send no write request besides the link.

## Live result on main

`bun qa/runner/cli.ts run --target main --only cli-share-existing-file-with-second-owner` on the
job's PostgreSQL and S3: passed, no missing or unexpected Engine-log request, teardown dropped every
schema.

## Tests

- `qa/runner/qa14495.test.mjs`: catalog registration and `--only` selection (AC-1, AC-3), English
  journey text, journey 2 left untouched, and `exercise` + `judge` against an in-memory Engine with
  one fault per criterion part (a copy on link, a changed copy, a move instead of a share, an ignored
  link, changed bytes with and without stale metadata, a refused download, a second owner linked
  before the CLI, an ignored `--link-to`, failing CLI commands).
- `qa/runner/qa14495-prerequisites.test.ts`: the real `local.sh` prerequisite path writes a blocked
  receipt and exits 77 without object storage or PostgreSQL (edge case).

## Parts

One part.
