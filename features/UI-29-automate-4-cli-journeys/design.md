# UI-29 design

All changes stay under `qa/`, plus this note. One launcher suite `launcher-ui29-cli`, harness in `qa/cli/ui29/`,
following the UI-28 cli launcher (`qa/cli/ui28/`). The exploratory harnesses the catalog pointed at
(`qa/exploratory/operator-{maintenance,runtime,config-conflicts}/`) need Docker and also run sibling journeys; they stay
as they are.

- `local.sh`: release pin, isolation and teardown from `qa/lib/launcher.sh`; the QA-14473 database probe (exit 77 with a
  blocked receipt); the signed CLI; the Engine-log check `qa/mcp/qa5/verify.py`. The Engine runs as `local_workspace`
  with filesystem storage, as every journey's `given` says, so no object store.
- `engine.sh`: stops and starts the Engine for the journey. `local.sh` runs `journey.mjs` as a coprocess and serves its
  requests (`stop`, `start [storage root]`), one JSON reply each. Only the parent process can read an exit code, and the
  launcher is the Engine's parent.
- `journey.mjs` (edges): operator and separate administrator from `createJourney().owner()` in
  `qa/lib/product-journey.mjs`; the CLI runs behind a recording loopback proxy; reads the storage folder and the Engine's
  own output.
- `cases.mjs`: `exercise(index, ports)` (I/O through injected ports) and `judge(index, seen)` (pure verdict).

## Inputs

- Journey text and criteria: `qa/journeys/catalog.json`; `--only` selection: `selectedCases` in `qa/runner/core/plan.ts`.
- Storage contract: `apps/engine/src/http/reference/settings.en.md`, "Filesystem object store": both variables come from
  the environment on every start; without the parent folder the Engine does not start and names `root_parent_missing`
  with a remedy.
- Revision contract (OpenAPI): `POST /v1/settings/revisions/{revision}/activate` answers 409 on a revision conflict.

## Cases

1. Graceful stop: upload, SIGTERM, exit code 0 without a forced kill and with the Engine's own completed-shutdown
   record; start; the CLI downloads the same bytes.
2. Persistence: upload; metadata over HTTP and the object on disk; restart as a new process; same metadata, same bytes
   through the CLI, same object under the configured root.
3. Missing parent: upload, stop, start with a root whose parent does not exist. The process must end with a non-zero
   code, never serve HTTP, and name the cause and remedy. Start with the original root: ready, same file.
4. Superseded candidate: save two revisions, activate the older one (409), the second operator reads an unchanged active
   revision; activate the newest, the second operator reads it as active and the CLI reads its value.

## Tests

- `qa/runner/ui29.test.mjs`: registration and `--only` selection (AC-1 to AC-5), English text, and `exercise` + `judge`
  against an in-memory Engine with one fault per checked behaviour.
- `qa/runner/ui29-engine.test.ts`: the real `engine.sh` with a small HTTP server as the Engine.
- `qa/runner/ui29-prerequisites.test.ts`: the real `local.sh` exits 77 with a blocked receipt without PostgreSQL.
- Live proof: `bun qa/runner/cli.ts run --target main --only <id>`.

## Decisions

- Each journey uploads its own bytes, so file deduplication cannot carry one journey's file into another.
- An Engine that a journey leaves stopped is started again before the next one; if that fails, the next one is blocked.
- The candidates set `log.level` to `debug` and `trace`. A quieter level would hide requests from the Engine-log check
  and turn a wrong activation into an inconclusive run.
- HTTP instead of a Chromium page for the revision readback: the channel is public HTTP and the answer is plain JSON.

One part.
