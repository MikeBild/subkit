# QA-14501 design

All changes stay under `qa/` (plus this note). One launcher suite `launcher-qa14501-cli` in
`qa/journeys/catalog.json`, harness in `qa/cli/qa14501/`, following the QA-14498 cli launcher
(`qa/cli/qa14498/`). The exploratory source the catalog pointed at (`qa/exploratory/execution-origin/journey.mjs:125`)
stays as it is: it renames over HTTP in a local Desktop session; its checks are reused as the expectations
below, with the rename and the runs through the signed CLI against a server-mode Engine and a separately
invited reader.

- `local.sh`: the QA-14498 launcher shell (PostgreSQL and object-storage readiness, exit 77 with a blocked
  receipt, release pin, `qa_launcher_prepare_cli` for the signed CLI, teardown through `qa/lib/launcher.sh`,
  Engine-log check through `qa/mcp/qa5/verify.py`).
- `journey.mjs`: bootstraps a server-mode Engine. The owner (administrator, the workflow operator) acts
  through the signed CLI behind a recording loopback proxy that claims every CLI request. A separately
  invited administrator is the independent HTTP reader.
- `cases.mjs`: `exercise(index, ports)` does I/O only through injected ports; `judge(index, seen)` is the
  pure verdict.

Expectations (catalog criterion; `http-api.en.md` "`q=<text>` searches name, slug, ..."; `subkit workflows
patch` "Change a workflow's name ... (the slug ... stay[s] as [it is])"):

- Two `workflows run` of the subject (old display name) and one of a neighbouring workflow. Before the
  rename, the reader's `GET /v1/executions?q=<old name>` returns exactly the two subject runs.
- `workflows patch <id> --name <new> --json` answers the new name and the unchanged slug; the reader reads
  the same through `GET /v1/workflows/{id}`.
- `q=<new name>` returns exactly the same two IDs; `q=<old name>` returns nothing.
- Each found run reopens with the same ID and workflow through `GET /v1/executions/{id}` (reader) and
  `executions get <id> --json` (CLI).

Neither display name is part of a slug and neither contains the other, so only the display name can match.

## Tests

- `qa/runner/qa14501.test.mjs`: catalog registration and `--only` selection (AC-1, AC-2), English journey
  text, fixture names that only match by display name, and `exercise` + `judge` against in-memory ports with
  one fault per part of the criterion.
- `qa/runner/qa14501-prerequisites.test.ts`: `local.sh` without PostgreSQL or object storage writes a
  blocked receipt and exits 77 (edge case).

## Parts

One part.
