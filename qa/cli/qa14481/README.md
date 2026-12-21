# QA-14481 cli journeys

Launcher suite `launcher-qa14481-cli` (`qa/journeys/catalog.json`):

- `cli-knowledge-source-lifecycle`
- `cli-package-transfer-and-reconcile-local-changes`
- `cli-recover-from-wrong-workflow-input-type`
- `cli-rename-file-at-openapi-unicode-length-limit`

```sh
bun qa/runner/cli.ts run --target main --only cli-rename-file-at-openapi-unicode-length-limit
```

`local.sh` is the QA-14477 launcher shell (PostgreSQL and object-storage readiness probes, exit 77 with a
blocked receipt per selected journey, the signed Linux CLI through `qa_launcher_prepare_cli`) on a
server-mode Engine from the release pin (`qa/lib/launcher.sh`). When the package journey is selected it
starts a second Engine of the same signed binary as the isolated target workspace: a sibling database
on the same PostgreSQL server (`target-database.mjs`, dropped at teardown) and the same object storage,
whose keys are tenant-scoped. A server that refuses the second database blocks only that journey.

`journey.mjs` bootstraps each workspace. The owner acts through the signed CLI with a key of their own;
the CLI talks to a loopback proxy per workspace that forwards to its Engine and claims every CLI request,
so each Engine's request log (`qa/mcp/qa5/verify.py` for the source, `qa/lib/verify-log.py` on
`target/attempt.json` for the target) explains every call. A separately invited administrator per
workspace is the independent HTTP reader. Interactive prompts run on a pseudo-terminal (`script`).

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. `knowledge-sources create` and `knowledge-sources patch --name`; the reader reads the original ID with
   the new name; the curator's HTTP delete answers `{"deleted":true}`; the same read answers 404 and the
   inventory no longer lists the source.
2. Source: a connector the workflow needs (other category), a decoy connector, an unpublished workflow and a
   skill in the selected category, a decoy workflow in another category. `packages export --only
   workflow,skill --category …`; on the target `packages import` on a terminal, cancelled at "Apply this
   plan?", leaves the inventory unchanged; `--yes` creates exactly the workflow, the skill and the required
   connector with one install record, the workflow unpublished and calling the target's connector; an
   identical import plans 3 unchanged and changes nothing; after a local draft edit the workflow is a
   conflict and keeps the edit; after aligning the draft by hand the import plans 3 unchanged again.
3. A saved workflow whose input schema requires `code` as text: `workflows run --input '{"code":17}'` is
   refused with HTTP 400 `input_schema_violation` and leaves the reader's history unchanged; the Unicode
   retry succeeds and the history lists exactly that execution, with the original string in its output.
4. `files patch --filename` with 255 multibyte characters (all in the Basic Multilingual Plane, so code
   points and UTF-16 units agree) is saved; 256 is refused with HTTP 400 `bad_request`; after each request
   the reader reads the same ID, the accepted name and the SHA-256 of the downloaded bytes.
