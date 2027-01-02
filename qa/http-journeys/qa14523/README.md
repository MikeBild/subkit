# QA-14523 http journeys

Launcher suite `launcher-qa14523-http` (`qa/journeys/catalog.json`):

- `http-file-finalize-repeat-preserves-content`
- `http-setup-connector-suggestions-boundary`
- `http-setup-first-job-boundary`
- `intake-body-edit-rejects-empty-replacement-without-changing-original`

```sh
bun qa/runner/cli.ts run --target main --only http-file-finalize-repeat-preserves-content
bun qa/runner/cli.ts run --target main --only launcher-qa14523-http
```

- `local.sh` is the QA-14518 launcher shell: a missing or unreachable PostgreSQL or object store writes a blocked
  receipt and exits 77; then the release pin, a server-mode Engine, teardown (`qa/lib/launcher.sh`) and the
  Engine-log check (`qa/mcp/qa5/verify.py`). The harness must be committed before a run.
- `journey.mjs` completes the setup before `started`: it invites the `member`, who writes everything, and the
  independent `reader`, and issues a second key of the member (`member-readback`) for the personal setup choices.
- `cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).

1. **A repeated finalize.** The member uploads unique bytes and finalizes them. The reader sees the file `ready` and
   downloads it. The same finalize again must answer `409 conflict`; the reader must then see the same version and
   SHA-256, still `ready`, and download the same bytes.
2. **50 connector suggestions.** `PUT /v1/identity/me/setup` with 50 slugs must be read back exactly by the second key.
   51 other slugs must answer `400 bad_request` and leave the first 50 in place.
3. **120 characters of first job.** The same with a text of 120 non-ASCII characters and another text of 121.
4. **An empty body edit.** The member collects a note and edits its body. The reader must see the new body and the
   unchanged `original_snapshot`. An empty body with the current version must answer `400 bad_request`, and the reader
   must see the same record as before.

The oversized values share nothing with the saved ones, so a truncated save cannot pass for a preserved one.
