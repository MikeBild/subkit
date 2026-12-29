# QA-14509 design

All work stays under `qa/` (plus this note). Both journeys share the given "Managed Cloud isolated signed Engine
and PostgreSQL, synthetic writer and independent reader", so they run in one launcher suite built on
`qa/lib/launcher.sh` and the QA-14491 server-mode launcher shell:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14509-http-installer-files` | `qa/http-installer-files/qa14509/` | server mode | `engine-installer-powershell-retains-windows-binary-and-destination`, `files-clear-category-removes-filter-match` |

The exploratory sources (`qa/exploratory/release-distribution-contract/journey.mjs`,
`qa/exploratory/file-metadata-validation/journey.mjs`) stay as they are; their checks are the starting point.

The harness has the usual three parts:

- `local.sh`: release pin, readiness of PostgreSQL and object storage with a blocked receipt and exit 77 when
  missing, Engine start, Engine-log check (`qa/mcp/qa5/verify.py`), teardown.
- `journey.mjs`: setup before `started` (bootstrap, writer key, invited reader, reader browser session), the
  ports, `attempt.json`.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the pure
  verdict.

Expectations come from the criteria and the documentation:

- OpenAPI `GET /install.ps1`: "Public subkit CLI installer for Windows PowerShell … PowerShell script
  (text/plain) … downloads subkit-windows-x64.exe … installs subkit.exe into the user's local programs folder."
  Judged: 200, `text/plain`, a PowerShell script, exactly the asset `subkit-windows-x64.exe`, a default
  destination `Join-Path $env:LOCALAPPDATA "Programs\…"` and no machine-wide destination, two identical reads.
- `UpdateFile.category` is nullable; the criterion names the default category `other` after a clear.
  `GET /v1/files?category=` is the filter, `GET /v1/files/{id}/content` the download.

Decisions:

- The installer is public: the release operator and the reader read it anonymously, one read each.
- The file's fixtures (upload, set, clear) are written by the owner's own key; every judged read is the invited
  member's. The download runs in the member's browser session (API-key login form): `guardFileEgress` holds an
  API-key download for a person's approval (`409 approval_required`, documented on the content route) whatever
  the category, so an API-key download would judge the Egress guard, not the criterion.

## Result on main

`bun qa/runner/cli.ts run --target main --only launcher-qa14509-http-installer-files`: both journeys `passed`.

## Tests

- `qa/runner/qa14509.test.mjs`: catalog registration and `--only` selection (AC-1..AC-3), English journey text,
  and `exercise` + `judge` against in-memory ports with one fault per part of each criterion.
- `qa/runner/qa14509-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a blocked
  receipt and exits 77 (edge case).

## Parts

One part.
