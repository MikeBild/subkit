# QA-14514 file metadata and history http journeys

Launcher suite `launcher-qa14514-http-files` (`qa/journeys/catalog.json`):

- `files-clear-description-removes-search-match`
- `files-content-history-retains-twenty-earlier-versions`
- `files-empty-metadata-patch-preserves-record`
- `files-human-description-filter-excludes-cleared`

```sh
bun qa/runner/cli.ts run --target main --only files-clear-description-removes-search-match
bun qa/runner/cli.ts run --target main --only files-content-history-retains-twenty-earlier-versions
bun qa/runner/cli.ts run --target main --only files-empty-metadata-patch-preserves-record
bun qa/runner/cli.ts run --target main --only files-human-description-filter-excludes-cleared
bun qa/runner/cli.ts run --target main --only launcher-qa14514-http-files
```

`local.sh` is the QA-14509 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable
service writes a blocked receipt and exits 77), the release pin, a server-mode Engine ("Managed Cloud isolated
signed Engine and PostgreSQL"), teardown through `qa/lib/launcher.sh` and the Engine-log check through
`qa/mcp/qa5/verify.py`.

`journey.mjs` completes the setup before `started`, so the Engine-log check covers the judged cases only: it
bootstraps the Engine, keeps the owner as the synthetic writer (with a key of their own), invites a separate
member as the independent reader and signs the reader in through the product's API-key login form for a browser
session.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`). The writer
uploads each fixture (`POST /v1/files/inline`) and writes every change; every judged read is the reader's.

1. **Clearing a description.** A unique term goes only into the description (never into the name, content type
   or category). The reader's `GET /v1/files?q=<term>` must list nothing before the description, exactly the file
   with it, and nothing after `PATCH /v1/files/{id}` with `description: null`. The reader reopens the same id and
   name with a null description.
2. **Twenty earlier versions.** The writer replaces the file 21 times (`POST /v1/files/{id}/replace`, distinct
   bytes each time so the duplicate-content guard never answers); each reply keeps the id and numbers the version
   2 to 22. The reader's `GET /v1/files/{id}/versions` must list 22 to 2 newest first (OpenAPI: "The newest 20
   earlier versions are kept"), with only 22 `current`, version 1 gone and each listed hash equal to the uploaded
   bytes. The reader's file shows version 22, and the reader's download returns the version 22 bytes.
3. **An empty metadata patch.** `PATCH /v1/files/{id}` with `{}` must answer `400 bad_request` (`UpdateFile`: send
   at least one of filename, description, category) and the reader's readback (name, description and its source,
   category, version, hash, update time) must stay unchanged. A following description edit must answer 200 and be
   read back by the reader on the same id and name.
4. **The human description filter.** After the writer saves a manual description, the reader's
   `GET /v1/files?description_source=human&q=<unique name>` must list exactly the file. After clearing the
   description, the filter must no longer list it, an unfiltered search must still find it, and the reader reopens
   the same id and name with a null description.

Downloads run in the reader's browser session: an API-key download is an external request that the documented
Egress guard holds for a person's approval (`409 approval_required`), independent of these criteria.
