# QA-17 design

All changes stay under `qa/`. The suite mirrors the merged QA-14 launcher suite
(`qa/mcp/qa14`): same signed-subject launcher (`qa/lib/launcher.sh`), release pin
(`qa/release-pin.sh`), MCP `Client` (`qa/exploratory/mcp-member-task/client.mjs`),
receipt log verifier (`qa/mcp/qa5/verify.py`) and PostgreSQL/object-storage
readiness probes that exit 77 before anything starts.

## Components

- New `qa/mcp/qa17/`: `local.sh` (launcher, prerequisites, blocked receipts),
  `journey.mjs` (bootstrap, identities, receipt), `cases.mjs` (exercises and
  verdicts), `database-ready.mjs`, `storage-ready.mjs`.
- Catalog: suite `launcher-qa17-mcp` (kind `launcher`, subject `main`) with the
  three cases; each journey becomes `automated` with `suite` and `source`.
- Regenerated `qa/journeys/mcp/*.md` via `bun qa/runner/cli.ts specs`.

## Inputs and triggers

- `core/plan.ts` `selectedCases` feeds the reservation's `selectedCases`;
  `local.sh` turns it into `QA_ONLY` (same path as QA-14, `qa/mcp/qa14/local.sh`).
- Expected HTTP shapes come from `packages/cli-core/src/engine-api/openapi.json`
  (`GET /v1/connectors`: `q` maxLength 200, `description_source` enum
  `llm|human`) and the existing exploratory harnesses
  `qa/exploratory/mcp-connector-address-and-order` and
  `qa/exploratory/mcp-connector-description-and-query`.

## Types and functions

- `exercise(index, {request, mcp})`: I/O through two injected ports, records
  observations; seeds through the administrator writer, reads HTTP with an
  independent member key and MCP with a second member's key.
- `judge(index, actual) -> {status:'passed'|'failed', expected, actual, diagnostic?}`:
  pure verdict. Unreachable Engine or timeout → `blocked`; anything else `failed`.

Per journey (each in its own category so cases never see each other's rows):

1. URL path: target URL `/polar-observatory-<n>`, peer `/rain-gauge-<n>`; the
   keyword appears only in the URL. HTTP `q` selects exactly the target (and
   the peer keyword exactly the peer); MCP `get_connector` returns the target URL.
2. Overlong query: `q` of 201 characters → 400 `bad_request`; a 200-character
   query is not refused (documented maxLength); the corrected `q` returns
   exactly the target; MCP `list_connectors` keeps target and peer.
3. Human provenance: authored description → `description_source=human` lists
   the target with `human`, `description_source=llm` excludes it; MCP detail
   returns the same description.

## Test plan

- `qa/runner/qa17.test.mjs`: AC-1..3 pass on correct behaviour; for each case,
  faults (URL not searched, peer leaks, wrong MCP URL, overlong accepted, 200
  refused, lost recovery, provenance mislabelled, LLM filter leaks, wrong MCP
  description) fail with expected/actual; unreachable Engine blocks.
- `qa/runner/qa17-selection.test.ts`: AC-4, each id selectable alone.
- `qa/runner/qa17-prerequisites.test.ts`: missing/refused PostgreSQL and object
  storage produce a blocked receipt and exit 77 (edge case).
- Live: `bun qa/runner/cli.ts run --target main --only <id>` for each id with
  the job's PostgreSQL and S3.

## Decisions

- Extend QA-14's directory instead of a new one: rejected, its receipts, hashes
  and tests pin exactly three ids.
- Share one generic connector-case module: rejected for now, two suites do not
  justify a refactor of a merged, accepted harness.
