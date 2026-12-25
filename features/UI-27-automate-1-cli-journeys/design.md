# UI-27 design

All changes stay under `qa/` (plus this note), as the spec requires. One launcher suite
`launcher-ui27-cli` in `qa/journeys/catalog.json`, harness in `qa/cli/ui27/`, following the
QA-14492 cli launcher (`qa/cli/qa14492/`). The exploratory harness the catalog pointed at
(`qa/cli/package27/round3.mjs`) needs the installed-Cockpit Compose stack and stays as it is.

- `local.sh`: the QA-14492 launcher shell (PostgreSQL and object-storage readiness probes, exit 77
  with a blocked receipt per selected journey, `qa_launcher_prepare_cli` for the signed CLI). Release
  pin, isolation and teardown stay with `qa/lib/launcher.sh`; `qa/mcp/qa5/verify.py` checks the
  Engine request log (every request in the judged window is claimed).
- `journey.mjs`: bootstraps a server-mode Engine; the owner (own key) uses the CLI behind a
  recording loopback proxy that also keeps the error `code` of a refused answer; a separately
  invited administrator with their own key is the independent HTTP reader.
- `cases.mjs`: `exercise(0, ports)` does I/O only through injected ports; `judge(0, seen)` is the
  pure verdict.

## Inputs

- Journey text and criterion: `qa/journeys/catalog.json` (`cli-runtime-log-window-recovers-after-limit-overflow`).
- Documented contract: OpenAPI `GET /v1/diagnostics/logs` (`limit` at most 2000, 400 for bad query
  parameters, entries `{ts, level, module, action, fields}`); `subkit logs --since --limit --module
  --action --json` prints the window as NDJSON (CLI help).
- `--only` selection: `qa/runner/core/plan.ts` `selectedCases` reads `suite.cases`.

## Case

1. Owner creates a synthetic workflow; the owner reads `GET /v1/workflows/<id>` once over HTTP: the
   controlled request, whose `http.request.completed` entry must be retained (`fields.path`).
2. `subkit logs --module http --action request.completed --since <ms> --limit 2001 --json`: the
   proxy must see `GET /v1/diagnostics/logs` answer 400 `bad_request`, the CLI must exit non-zero and
   print no entry. The reader's own `limit=2001` request must answer 400 `bad_request` without entries.
3. The same CLI command with `--limit 2000` must exit 0, the proxy must see 200, and the NDJSON must
   contain the controlled entry (module `http`, action `request.completed`, exact path).
4. The reader reads `limit=2000` independently: 200 and the same entry (same `ts` and path).

## Tests

- `qa/runner/ui27.test.mjs`: catalog registration and `--only` selection (AC-1, AC-2), English text,
  and `exercise` + `judge` against an in-memory log ring with one fault per criterion part (2001
  accepted, wrong error code, refused CLI still printing rows, CLI exit 0 on refusal, 2000 refused,
  controlled entry missing from the CLI or from the reader, a different path).
- `qa/runner/ui27-prerequisites.test.ts`: the real `local.sh` prerequisite path writes a blocked
  receipt and exits 77 without object storage or PostgreSQL (edge case).

## Decisions

- New suite instead of extending `launcher-qa14492-cli`: that suite's tests pin its case list.
- `--json` output instead of the pretty print: the exact entry is compared field by field.

## Parts

One part.
