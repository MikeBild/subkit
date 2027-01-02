# UI-29 cli journeys: one Engine that is stopped, misconfigured and restarted

Launcher suite `launcher-ui29-cli` (`qa/journeys/catalog.json`):

- `operator-maintenance-stop-finishes-gracefully-and-reopens-result`
- `operator-persist-upload-in-configured-filesystem-root`
- `operator-recover-startup-from-missing-storage-parent`
- `operator-refuse-activation-of-superseded-runtime-candidate`

```sh
bun qa/runner/cli.ts run --target main --only operator-recover-startup-from-missing-storage-parent
```

`local.sh` starts a local-workspace Engine (filesystem storage) from the release pin through `qa/lib/launcher.sh` and
prepares the signed Linux CLI of the subject. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it
from a loopback `DATABASE_URL`); a missing or unreachable database writes a blocked receipt and exits 77. It needs no
object store.

`engine.sh` stops and starts that Engine while the journey runs. The launcher is the Engine's parent, so only it can read
the exit code. It runs `journey.mjs` as a coprocess: the journey prints `stop` or `start [storage root]` and reads one
JSON reply. A start reuses the executable, environment and working directory of the first one; only
`OBJECT_STORAGE_ROOT` can be replaced. A stop is forced after 155 seconds, longer than the Engine's own limit of 140.

`journey.mjs` signs in the operator and adds a second operator, a separate administrator with their own key. It
allows workspace Egress, because downloads with an API key otherwise wait for a person's approval. The CLI talks to a loopback proxy that claims every request in `attempt.json` for the Engine-log check
(`qa/mcp/qa5/verify.py`). `engine-control.json` holds each stop and start with the Engine's own shutdown and refusal
records. API keys are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`). Every journey uploads
bytes of its own.

1. **Graceful stop:** after SIGTERM the Engine must exit 0 on its own and record a completed shutdown. After the next
   start the CLI must download the uploaded bytes.
2. **Persistence:** the file's HTTP metadata, its bytes through the CLI and the object below the configured root must be
   the same before and after a restart as a new process.
3. **Missing parent:** started with a storage root whose parent folder does not exist, the Engine must end with a non-zero
   code, answer no HTTP request, leave the parent missing and name `root_parent_missing` with a remedy for
   `OBJECT_STORAGE_ROOT`. With the original root it must become ready and serve the same file.
4. **Superseded candidate:** two revisions are saved one after the other. Activating the older one must answer 409, and
   the second operator must read an unchanged active revision. Activating the newest must succeed: the second operator
   reads it as active and the CLI reads its value.
