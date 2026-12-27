# QA-14501 cli journey

Launcher suite `launcher-qa14501-cli` (`qa/journeys/catalog.json`):

- `execution-history-search-reopens-run-after-workflow-display-rename`

```sh
bun qa/runner/cli.ts run --target main --only execution-history-search-reopens-run-after-workflow-display-rename
```

`local.sh` is the QA-14498 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject
(`qa_launcher_prepare_cli`, version and digest checked). Without Docker it needs
`QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt and exits 77.

`journey.mjs` bootstraps the workspace. The owner (an administrator, the workflow operator) acts through
the signed CLI with a key of their own; the CLI talks to a loopback proxy that forwards to the Engine and
claims every CLI request in `attempt.json`. A separately invited administrator is the independent HTTP
reader. Setup (bootstrap, keys, the invitation) happens before `started`, so the Engine-log check
(`qa/mcp/qa5/verify.py`) covers the judged case only. One-time key values, invitation tokens and session
cookies are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`).
The owner creates the subject workflow (display name `Synthetic morning intake board`, slug
`qa14501-history-subject`) and a neighbouring workflow, approves both through the Cockpit session, and
starts two subject runs and one neighbour run with `workflows run`. The search (`GET /v1/executions?q=`,
`http-api.en.md`: "`q=<text>` searches name, slug, ...") matches name and slug, so neither display name
is part of a slug.

1. Before the rename, the reader's search for the old display name must return exactly the two subject runs.
2. `workflows patch <id> --name "Synthetic evening handover ledger" --json` must answer the new name and the
   unchanged slug; the reader then reads the same through `GET /v1/workflows/{id}`.
3. The reader's search for the new display name must return exactly the same two run IDs (the neighbour
   run never), and the search for the old display name must return nothing.
4. Every run the new name found is reopened by the reader (`GET /v1/executions/{id}`) and through
   `executions get <id> --json`: same ID, same workflow.
