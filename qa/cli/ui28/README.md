# UI-28 cli journey

Launcher suite `launcher-ui28-cli` (`qa/journeys/catalog.json`):

- `operator-keeps-pending-settings-when-unsupervised-restart-is-refused`

```sh
bun qa/runner/cli.ts run --target main --only operator-keeps-pending-settings-when-unsupervised-restart-is-refused
```

`local.sh` starts a local-workspace Engine (filesystem storage) from the release pin through `qa/lib/launcher.sh` and
prepares the signed Linux CLI of the subject. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it
from a loopback `DATABASE_URL`); a missing or unreachable database writes a blocked receipt and exits 77. It needs no
object store.

`journey.mjs` signs in the operator and adds a second operator, a separate administrator with their own key. The
operator's CLI talks to a loopback proxy that claims every request in `attempt.json` and keeps the error `code` of a
refused answer. Setup happens before `started`, so the Engine-log check (`qa/mcp/qa5/verify.py`) covers the judged case
only. API keys are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. The operator saves `errors.ring_size` as a new revision and activates it. The second operator must read it as
   `restart_required`, with that field pending, on an Engine that is not declared supervised.
2. `subkit system restart --wait --json` must send one `POST /v1/system/restart` that answers 409 `not_supervised`, exit
   non-zero and print `accepted: false` with that code.
3. The second operator reopens `GET /v1/system/restart-status` and the revision at once and again after five seconds. The
   boot id, start time, saved and active revision, activation status, pending field and saved value must be unchanged.
   The second look catches a restart that starts only after the answer.
