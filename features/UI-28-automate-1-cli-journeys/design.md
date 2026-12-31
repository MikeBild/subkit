# UI-28 design

All changes stay under `qa/`, plus this note. One launcher suite `launcher-ui28-cli`, harness in `qa/cli/ui28/`,
following the UI-27 cli launcher (`qa/cli/ui27/`). The exploratory harness the catalog pointed at
(`qa/exploratory/operator-restart-requests/`) needs Docker and also runs a sibling journey; it stays as it is.

- `local.sh`: release pin, isolation and teardown from `qa/lib/launcher.sh`; the QA-14473 database probe (exit 77 with
  a blocked receipt); the signed CLI through `qa_launcher_prepare_cli`; the Engine-log check `qa/mcp/qa5/verify.py`.
  The Engine runs as `local_workspace` with filesystem storage, as the journey's `given` says, so no object store.
- `journey.mjs` (edges): owner and separate administrator from `createJourney().owner()` in
  `qa/lib/product-journey.mjs`; the CLI runs behind a loopback proxy that records each request, its status and the
  error `code`.
- `cases.mjs`: `exercise(ports)` (I/O through injected ports) and `judge(seen)` (pure verdict).

## Inputs

- Journey text and criterion: `qa/journeys/catalog.json`; `--only` selection: `selectedCases` in `qa/runner/core/plan.ts`.
- Documented contract (OpenAPI): `POST /v1/system/restart` answers 409 `not_supervised` unless
  `server.restart_supervised` is on; `GET /v1/system/restart-status` names `boot_id`, `saved_revision`,
  `active_revision`, `activation_status` and `pending_restart_fields`; `GET /v1/settings/revisions/{revision}`
  returns the immutable revision. `errors.ring_size` requires a restart (`apps/engine/src/config/schema.ts`).

## Case

1. The second operator reads the baseline status: unsupervised, nothing pending.
2. The first operator saves `errors.ring_size` as a new revision and activates it: `restart_required`. The second
   operator reads the pending status and the revision.
3. The first operator runs `subkit system restart --wait --json`: exactly one `POST /v1/system/restart`, answered 409
   `not_supervised`; the CLI exits non-zero and prints `accepted: false` with that code.
4. The second operator reopens status and revision at once and again after five seconds (an accepted restart ends the
   process only after a short delay): same boot id and start time, same saved and active revision, still
   `restart_required` with the same pending field and value.

## Tests

- `qa/runner/ui28.test.mjs`: registration and `--only` selection (AC-1, AC-2), English text, and `exercise` + `judge`
  against an in-memory Engine with one fault per checked behaviour.
- `qa/runner/ui28-prerequisites.test.ts`: the real `local.sh` exits 77 with a blocked receipt without PostgreSQL.
- Live proof: `bun qa/runner/cli.ts run --target main --only <id>`.

## Decisions

- HTTP instead of a Chromium page for the status readback: the channel is public HTTP and the status is plain JSON.
- An Engine that ends itself cannot answer the second operator; the verdict reports that together with the CLI answer.
- The `given` describes the shared session of the original observation. Its last sentence (restart after a supervised
  exit) belongs to the sibling journey; here the boot identity must not change, so nothing restarts the Engine.

One part.
