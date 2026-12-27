# UI-27 cli journey

Launcher suite `launcher-ui27-cli` (`qa/journeys/catalog.json`):

- `cli-runtime-log-window-recovers-after-limit-overflow`

```sh
bun qa/runner/cli.ts run --target main --only cli-runtime-log-window-recovers-after-limit-overflow
```

`local.sh` is the QA-14492 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject
(`qa_launcher_prepare_cli`, version and digest checked). Without Docker it needs
`QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt per
selected journey and exits 77.

`journey.mjs` bootstraps the workspace. The owner acts through the signed CLI with a key of their
own; the CLI talks to a loopback proxy that forwards to the Engine, claims every CLI request in
`attempt.json` and keeps the error `code` of a refused answer. A separately invited administrator
is the independent HTTP reader. Setup (bootstrap, the reader's invitation) happens before
`started`, so the Engine-log check (`qa/mcp/qa5/verify.py`) covers the judged case only. One-time
key values and invitation tokens are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. The owner creates a synthetic workflow and reads it once over HTTP: the controlled request.
2. `subkit logs --module http --action request.completed --since <ms> --limit 2001 --json` must
   send one `GET /v1/diagnostics/logs` that answers 400 `bad_request`, exit non-zero and print no
   row. The reader's own `limit=2001` request must answer 400 `bad_request` without entries.
3. The same command with `--limit 2000` must answer 200, exit 0 and print the controlled
   `http`/`request.completed` entry with the exact workflow path; the reader's `limit=2000` request
   must answer 200 with the same entry (same timestamp and path).
