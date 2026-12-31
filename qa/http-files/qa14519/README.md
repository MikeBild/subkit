# QA-14519 finalize-before-upload http journey

Launcher suite `launcher-qa14519-http-files` (`qa/journeys/catalog.json`):

- `http-file-finalize-before-upload-recovers`

```sh
bun qa/runner/cli.ts run --target main --only http-file-finalize-before-upload-recovers
bun qa/runner/cli.ts run --target main --only launcher-qa14519-http-files
```

`local.sh` is the QA-14515 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable
service writes a blocked receipt and exits 77), the release pin, a server-mode Engine ("Managed Cloud isolated
signed Engine and PostgreSQL"), teardown through `qa/lib/launcher.sh` and the Engine-log check through
`qa/mcp/qa5/verify.py`.

`journey.mjs` completes the setup before `started`, so the Engine-log check covers the judged case only: it
bootstraps the Engine, keeps the owner as the synthetic writer (with a key of their own) and invites a separate
member as the independent reader (with a key of their own, signed in through the API-key login form). Besides
the JSON port `call` it offers `raw` for the bytes of the upload slot and `download` for the reader's browser
session: an API-key download is an external request that the documented Egress rule holds for a person's
approval (`409 approval_required`).

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`). Every write is
the writer's; every judged read is the reader's.

1. **A finalize before the upload recovers.** The writer allocates an upload slot for unique bytes
   (`POST /v1/files/batch-create`, no SHA-256, so no deduplication) and, before uploading anything, finalizes it
   with the SHA-256 of those bytes (`POST /v1/files/{id}/finalize`). That finalize must report the missing object
   as the documented `404 not_found`. The slot must not be consumed: the reader still sees the same file as
   `pending`. The writer then uploads the bytes to the granted URL (`PUT /v1/files/{id}/upload`, 200) and
   finalizes again (200, `ready`). The reader sees the same file `ready` with the uploaded SHA-256 and downloads
   exactly the uploaded bytes in their session (`GET /v1/files/{id}/content`).
