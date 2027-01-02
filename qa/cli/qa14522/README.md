# QA-14522 cli journeys

Launcher suite `launcher-qa14522-cli` (`qa/journeys/catalog.json`):

- `operator-reject-invalid-runtime-batch-without-partial-write`
- `operator-reject-live-storage-root-change-without-moving-objects`

```sh
bun qa/runner/cli.ts run --target main --only operator-reject-invalid-runtime-batch-without-partial-write
bun qa/runner/cli.ts run --target main --only operator-reject-live-storage-root-change-without-moving-objects
```

`local.sh` starts a local-workspace Engine (filesystem storage) from the release pin through `qa/lib/launcher.sh` and
prepares the signed Linux CLI of the subject. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it
from a loopback `DATABASE_URL`); a missing or unreachable database writes a blocked verdict per selected journey and
exits 77. It needs no object store.

`journey.mjs` signs in the operator and adds a second operator, a separate administrator with their own key. The
owner allows Egress for the workspace, because a download with an API key asks a person by default. The CLI talks to a loopback proxy that claims every request in `attempt.json`. Setup happens before `started`, so the Engine-log
check (`qa/mcp/qa5/verify.py`) covers the judged cases only. API keys are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`):

1. **Mixed batch.** The operator sends `PATCH /v1/settings` with a valid `log.level` and `errors.ring_size: 0`. It must
   answer 422. The second operator reopens the state, the whole revision history with its digests and both effective
   values over HTTP and with `subkit settings get`, at once and again after five seconds: nothing may have changed. As a
   control, the same log level alone is then saved on the same expected revision, activated and must show up in both
   readbacks.
2. **Storage root.** The operator uploads a file with the CLI, then tries to move `storage.filesystem.root` to another
   existing folder with `PUT /v1/settings/{path}`, the same with `force`, and `PATCH /v1/settings`. Each must answer 422.
   The second operator must read the same binding and revision over HTTP and in the CLI. A later upload must be stored
   once in the original folder, seen directly on disk, and download with the same bytes. The earlier file must stay where
   it was, and the other folder must stay empty.
