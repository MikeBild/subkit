# QA-14504 chat attachment unlink journey

Launcher suite `launcher-qa14504-chat-attachments` (`qa/journeys/catalog.json`):

- `chat-member-unlinks-only-selected-same-name-attachment`

```sh
bun qa/runner/cli.ts run --target main --only chat-member-unlinks-only-selected-same-name-attachment
```

`local.sh` is the QA-14494 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner
derives it from a loopback `DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or
unreachable service writes a blocked receipt for the selected journey and exits 77.

`journey.mjs` bootstraps the workspace. The owner allows workspace Egress, the documented way to
download a file's bytes with an API key without a question (`when-subkit-asks.en.md`). It invites one
member and issues two separate keys for that member: `writer` creates the chats, uploads and unlinks;
`reader` is the independent HTTP readback of the chat's links and of the stored bytes. Plaintext keys
are redacted from the receipts. `cases.mjs` holds the steps (`exercise`, I/O through an injected port)
and the pure verdict (`judge`) against the catalog criterion and the documented conversation attachment
routes (`POST`/`GET /v1/conversations/{id}/attachments`, `DELETE …/attachments/{slug}` answering 204 and
404 `not_found`, `GET /v1/files/{id}/content`). `qa/mcp/qa5/verify.py` then checks every claimed HTTP
call against the Engine log.

The journey uploads two files named `dispatch.txt` with different bytes into one chat, next to an
untouched control chat. It unlinks the first upload by its slug and repeats that unlink. It passes when
the unlink answers 204, the chat then lists exactly the sibling with its unchanged id, slug and name,
the repeat answers 404 `not_found` and leaves the sibling linked, the control chat stays empty, and both
stored files still download with their original bytes.

The older Docker harness `qa/chat-package23/r4.mjs` covers the same behaviour on a Compose release and
stays as it is.
