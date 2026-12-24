# QA-14494 chat composer claim journeys

Launcher suite `launcher-qa14494-chat-composer` (`qa/journeys/catalog.json`):

- `chat-composer-claim-entire-tray-without-selection`
- `chat-composer-concurrent-claim-keeps-single-destination`

```sh
bun qa/runner/cli.ts run --target main --only chat-composer-claim-entire-tray-without-selection
bun qa/runner/cli.ts run --target main --only chat-composer-concurrent-claim-keeps-single-destination
```

`local.sh` is the QA-14491 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner
derives it from a loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or
unreachable service writes a blocked receipt per selected journey and exits 77.

`journey.mjs` bootstraps the workspace, invites one member and issues three separate keys for that
member: `writer` stages files, creates chats and claims; `rival` is the second, concurrent claimer;
`reader` is the independent HTTP readback of the tray and of the chats' attachments with their digests.
The composer tray belongs to a person, so all three keys belong to the same member. Plaintext keys
are redacted from the receipts. `cases.mjs` holds the steps (`exercise`, I/O through an injected
port) and the pure verdict (`judge`) against the documented claim API
(`apps/engine/src/http/reference/reference-files-results-signals.en.md`). `qa/mcp/qa5/verify.py`
then checks every claimed HTTP call against the Engine log.

The older Docker harnesses `qa/chat-package23/r2.mjs` and `qa/chat-composer-concurrent/` cover the
same behaviour on a Compose release and stay as they are.
