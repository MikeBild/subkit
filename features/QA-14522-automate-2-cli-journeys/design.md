# QA-14522 design

All changes stay under `qa/`, plus this note. One launcher suite `launcher-qa14522-cli`, harness in `qa/cli/qa14522/`,
following the UI-28 cli launcher (`qa/cli/ui28/`). The exploratory harnesses the catalog pointed at
(`qa/exploratory/operator-config-conflicts/`, `qa/exploratory/operator-maintenance/`) need Docker and also run sibling
journeys; they stay as they are.

- `local.sh`: release pin, isolation and teardown from `qa/lib/launcher.sh`; the QA-14473 database probe (exit 77 with a
  blocked receipt per selected journey); the signed CLI through `qa_launcher_prepare_cli`; the Engine-log check
  `qa/mcp/qa5/verify.py`. The Engine runs as `local_workspace` with filesystem storage, so no object store is needed.
- `journey.mjs` (edges): owner and separate administrator from `createJourney().owner()` in `qa/lib/product-journey.mjs`;
  the CLI runs behind a loopback proxy that claims each request; the object folder is read directly from disk.
- `cases.mjs`: per journey `exercise(id, ports)` (I/O through injected ports) and `judge(id, seen)` (pure verdict).

## Inputs

- Journey text and criteria: `qa/journeys/catalog.json`; `--only`: `selectedCases` in `qa/runner/core/plan.ts` writes
  `selectedCases` of the reservation that `local.sh` reads.
- Documented contract, settings: OpenAPI `PATCH /v1/settings` (422 for an invalid patch), `GET /v1/settings/runtime`,
  `GET /v1/settings/revisions[/{revision}]`, `GET /v1/settings/{path}`. `errors.ring_size` is a positive integer.
- Documented contract, storage: "Filesystem object store" in `apps/engine/src/http/reference/settings.en.md`:
  `storage.backend` and `storage.filesystem.root` are bootstrap-only and the settings APIs refuse to write them; the
  folder is the whole object store.

## Cases

1. Mixed batch. The second operator reads state, revision list, digest and both effective values; the first operator
   patches a valid `log.level` with `errors.ring_size: 0`. The second operator reopens everything over HTTP and through
   the CLI, at once and after a pause. Control at the end: the same log level alone, on the same expected revision, is
   saved, activated and becomes effective, so the refusal was about the ring size and the readback can see a change.
2. Storage root. A first file is uploaded with the CLI. The operator then tries to move the root to an existing, writable
   folder with `PUT /v1/settings/{path}`, the same with `force`, and with `PATCH /v1/settings`. Each must answer 422.
   The binding (HTTP as the second operator, and CLI) and the revision must be unchanged. A second upload must land
   once in the original folder, read back with the same bytes, the first file must not move, and the other folder must
   stay empty.

## Tests

- `qa/runner/qa14522.test.mjs`: registration and `--only` selection (AC-1..AC-3), English text, and `exercise` + `judge`
  against an in-memory Engine with one fault per checked behaviour.
- `qa/runner/qa14522-prerequisites.test.ts`: the real `local.sh` exits 77 with blocked receipts without PostgreSQL.
- Live proof: `bun qa/runner/cli.ts run --target main --only <id>` for each journey.

## Decisions

- HTTP instead of a Chromium page for the reopened responses, as in UI-28: the channel is public HTTP and plain JSON.
- `force: true` is tried too: without it a generic "needs a restart" answer could look like a refusal of the binding.
- The owner allows Egress for the workspace during setup (`qa/lib/workspace-egress.mjs`): a download with an API key
  otherwise answers 409 `approval_required`, as `when-subkit-asks.en.md` documents. The journey is not about that rule.
- The control changes `log.level` to `debug`, never to `warn`: the Engine-log check needs the request entries.

One part.
