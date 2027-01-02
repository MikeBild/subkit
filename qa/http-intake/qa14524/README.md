# QA-14524 inbox http journeys

Launcher suite `launcher-qa14524-http-intake` (`qa/journeys/catalog.json`):

- `intake-collector-recovers-from-invalid-json-attachment`
- `intake-collector-redacts-credential-in-persisted-original`

```sh
bun qa/runner/cli.ts run --target main --only intake-collector-recovers-from-invalid-json-attachment
bun qa/runner/cli.ts run --target main --only intake-collector-redacts-credential-in-persisted-original
```

`local.sh` is the QA-14519 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable service
writes a blocked receipt and exits 77), the release pin, a server-mode Engine, teardown through `qa/lib/launcher.sh`
and the Engine-log check through `qa/mcp/qa5/verify.py`.

`journey.mjs` completes the setup before `started`: it bootstraps the Engine and invites two members with a key of
their own, the collector and the independent reader. The reader also signs in through the API-key login form,
because the documented Egress rule holds an API-key download for a person's approval.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`). Every write is
the collector's; every judged read is the reader's.

1. **A malformed JSON attachment is corrected under the same request ID.** The collector uploads malformed JSON as
   `application/json` (`POST /v1/intake/items/file`) and must get `422 content_type_mismatch`. The reader's complete
   item and file lists must be unchanged. The collector sends the corrected bytes with the same `client_request_id`
   (201). The reader's lists must gain exactly one item and one file, the item text must be the exact JSON, and the
   download of the attached file must return the exact bytes.
2. **A credential reaches neither stored copy.** The collector captures two ordinary lines with a synthetic token
   between them (`POST /v1/intake/items`). The reader reopens the item: `original_snapshot.body` and `body` must keep
   both ordinary lines and hold no part of the token, and no other field may hold it either. The token is made at run
   time and masked in the evidence.
